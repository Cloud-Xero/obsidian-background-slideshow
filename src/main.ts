import { debounce, Plugin } from "obsidian";
import {
	type BackgroundSlideshowSettings,
	type ImageData,
	DEFAULT_SETTINGS,
	BackgroundSlideshowSettingTab,
	normalizeImageEffectSettings,
} from "./settings";
import { collectWorkspaceDocuments, Slideshow } from "./slideshow";
import { applyTransparency, isTransparencyActive } from "./transparency";
import { applyImageEffects } from "./image-effects";
import { isPathWithinFolder } from "./vault-file";

// 保存データを手編集された場合に備え、theme が既知の3値かを判定する
const isImageTheme = (theme: unknown): theme is ImageData["theme"] =>
	theme === "both" || theme === "light" || theme === "dark";

export default class BackgroundSlideshowPlugin extends Plugin {
	settings!: BackgroundSlideshowSettings;

	private readonly slideshow = new Slideshow(this.app, () => this.settings);

	// フォルダ指定の中身が変わったとき、続けて起きた変更をまとめて1回だけ作り直す
	private readonly restartSlideshowDebounced = debounce(
		() => {
			// ランダム画像モードではフォルダ項目を使わないため、作り直すと表示中の画像が不意に変わる
			if (this.settings.enabled && !this.settings.useRandomImages) {
				this.startSlideshow();
			}
		},
		1000,
		true,
	);

	// 可視性とフォーカスの変化をまとめて受け、見えているかどうかだけを
	// スライドショーに伝える。「別のウィンドウの裏」は Web API で検出できないため、
	// フォーカス喪失を非表示の近似として使う
	private readonly updateVisibilityDebounced = debounce(
		() => {
			this.slideshow.setVisible(this.isAnyWindowVisible());
		},
		100,
		true,
	);

	// 監視中の document と、その監視を外す関数。ポップアウトウィンドウが
	// 閉じたときに外せるよう、document ごとに解除関数を持つ
	private readonly visibilityCleanups = new Map<Document, () => void>();

	async onload() {
		await this.loadSettings();

		this.addSettingTab(new BackgroundSlideshowSettingTab(this.app, this));

		// テーマや CSS が変わったとき、透過を適用している間だけ新しい色で作り直す。
		// 明/暗が切り替わったときは、手動モードのスライドショーを新しい対象一覧で作り直す
		let wasDarkMode = this.app.isDarkMode();
		this.registerEvent(
			this.app.workspace.on("css-change", () => {
				// どれかのウィンドウで透過が適用中なら、全ウィンドウで作り直す
				const anyActive = this.slideshow
					.getAttachedDocuments()
					.some((doc) => isTransparencyActive(doc));
				if (anyActive) {
					this.applyTransparency();
				}
				const isDark = this.app.isDarkMode();
				if (isDark === wasDarkMode) return;
				wasDarkMode = isDark;
				if (this.settings.enabled && !this.settings.useRandomImages) {
					this.startSlideshow();
				}
			}),
		);

		// 非表示の間（最小化・モバイルのバックグラウンド・フォーカス喪失）は
		// 切り替えと画像読み込みを止める。読み込み時点で非表示なら開始も保留する。
		// 監視は document ごとに張り、ポップアウトウィンドウの開閉で追従する
		for (const doc of collectWorkspaceDocuments(this.app)) {
			this.watchDocument(doc);
		}
		this.slideshow.setVisible(this.isAnyWindowVisible());

		this.registerEvent(
			this.app.workspace.on("window-open", (win) => {
				this.watchDocument(win.doc);
				// 実行中なら新しいウィンドウにも背景を付ける
				this.slideshow.attachDocument(win.doc);
				this.updateVisibilityDebounced();
			}),
		);
		this.registerEvent(
			this.app.workspace.on("window-close", (win) => {
				this.slideshow.detachDocument(win.doc);
				this.unwatchDocument(win.doc);
				this.updateVisibilityDebounced();
			}),
		);

		this.app.workspace.onLayoutReady(() => {
			// レイアウト復元で既に開いているポップアウトも監視対象に加える
			for (const doc of collectWorkspaceDocuments(this.app)) {
				this.watchDocument(doc);
			}
			this.slideshow.setVisible(this.isAnyWindowVisible());
			if (this.settings.enabled) {
				this.startSlideshow();
			}
			// Vault の読み込み時に create が大量に来るため、レイアウト完了後に登録する
			this.registerVaultEvents();
		});

		this.addCommand({
			id: "toggle-slideshow",
			name: "Toggle",
			callback: () => {
				this.settings.enabled = !this.settings.enabled;
				void this.saveSettings();
				if (this.settings.enabled) {
					this.startSlideshow();
				} else {
					this.stopSlideshow();
				}
			},
		});

		this.addCommand({
			id: "next-image",
			name: "Next image",
			callback: () => this.nextImage(),
		});

		this.addCommand({
			id: "previous-image",
			name: "Previous image",
			callback: () => this.previousImage(),
		});

		this.addCommand({
			id: "toggle-pause",
			name: "Toggle pause",
			callback: () => this.togglePause(),
		});
	}

	onunload() {
		this.restartSlideshowDebounced.cancel();
		this.updateVisibilityDebounced.cancel();
		for (const doc of [...this.visibilityCleanups.keys()]) {
			this.unwatchDocument(doc);
		}
		this.stopSlideshow();
	}

	// ウィンドウごとに可視性・フォーカスイベントを張る。
	// 同じ document への二重登録はしない
	private watchDocument(doc: Document): void {
		if (this.visibilityCleanups.has(doc)) return;
		const update = this.updateVisibilityDebounced;
		const win = doc.defaultView;
		doc.addEventListener("visibilitychange", update);
		win?.addEventListener("blur", update);
		win?.addEventListener("focus", update);
		this.visibilityCleanups.set(doc, () => {
			doc.removeEventListener("visibilitychange", update);
			win?.removeEventListener("blur", update);
			win?.removeEventListener("focus", update);
		});
	}

	private unwatchDocument(doc: Document): void {
		this.visibilityCleanups.get(doc)?.();
		this.visibilityCleanups.delete(doc);
	}

	// 「表示中」= 監視中の document のどれかが見えてフォーカスを持っている。
	// フォーカスは同時に1つのウィンドウにしか付かないため、
	// どれか1つでも見えていればスライドショーを動かし続ける
	private isAnyWindowVisible(): boolean {
		for (const doc of this.visibilityCleanups.keys()) {
			if (!doc.hidden && doc.hasFocus()) return true;
		}
		return false;
	}

	// 指定したフォルダの中身の追加・削除・改名を追い、変わったらスライドショーを作り直す
	private registerVaultEvents(): void {
		const restartIfFolderChanged = (paths: string[]) => {
			// 表示対象のフォルダだけを追う（getImageUrls と同じく現在のテーマで絞る）。
			// 対象外のフォルダの変更で作り直すと、画像一覧は同じなのに先頭へ戻ってしまう
			const currentTheme = this.app.isDarkMode() ? "dark" : "light";
			const folderPaths = this.settings.images
				.filter(
					(image) =>
						image.enabled &&
						image.type === "folder" &&
						(image.theme === "both" || image.theme === currentTheme),
				)
				.map((image) => image.path);
			if (folderPaths.length === 0) return;
			const affected = folderPaths.some((folderPath) =>
				paths.some((path) => isPathWithinFolder(path, folderPath)),
			);
			if (affected) this.restartSlideshowDebounced();
		};

		this.registerEvent(
			this.app.vault.on("create", (file) =>
				restartIfFolderChanged([file.path]),
			),
		);
		this.registerEvent(
			this.app.vault.on("delete", (file) =>
				restartIfFolderChanged([file.path]),
			),
		);
		// 改名は新旧どちらのパスでも判定する（フォルダ内への移動・フォルダ自身の改名の両方を拾う）
		this.registerEvent(
			this.app.vault.on("rename", (file, oldPath) =>
				restartIfFolderChanged([file.path, oldPath]),
			),
		);
	}

	async loadSettings() {
		const savedData =
			(await this.loadData()) as Partial<BackgroundSlideshowSettings> | null;
		this.settings = Object.assign({}, DEFAULT_SETTINGS, savedData);

		// data.json の手編集などで残った範囲外・非数値は読み込み時に既定値へ戻す
		normalizeImageEffectSettings(this.settings);

		// 既存設定のマイグレーション（旧キー useUnsplashRandom → useRandomImages）
		if (savedData && "useUnsplashRandom" in savedData) {
			if (!("useRandomImages" in savedData)) {
				this.settings.useRandomImages = Boolean(savedData.useUnsplashRandom);
			}
			delete (this.settings as { useUnsplashRandom?: boolean })
				.useUnsplashRandom;
			await this.saveSettings();
		}

		// 既存設定のマイグレーション（文字列配列 → オブジェクト配列）
		if (
			this.settings.images.length > 0 &&
			typeof this.settings.images[0] === "string"
		) {
			this.settings.images = (this.settings.images as unknown as string[]).map(
				(path) => ({
					type: "file",
					path,
					enabled: true,
					theme: "both",
				}),
			);
			await this.saveSettings();
		}

		// 既存設定のマイグレーション（type の無い項目 → type: "file"、theme の無い・未知の値の項目 → theme: "both"）
		// 保存データには type・theme が無い、または未知の値が残るため、ここでは部分的な型として扱う
		const loadedImages = this.settings.images as Partial<ImageData>[];
		if (
			loadedImages.some(
				(imageData) =>
					imageData?.type === undefined || !isImageTheme(imageData?.theme),
			)
		) {
			this.settings.images = loadedImages
				// null などオブジェクトでない要素が混ざっていても落ちないよう除く
				.filter((imageData) => imageData && typeof imageData === "object")
				.map((imageData) => ({
					type: imageData.type ?? "file",
					path: imageData.path ?? "",
					enabled: imageData.enabled ?? true,
					theme: isImageTheme(imageData.theme) ? imageData.theme : "both",
				}));
			await this.saveSettings();
		}

		// デフォルト値や読み込んだデータのオブジェクトと配列・要素を共有しないよう複製する
		this.settings.images = this.settings.images.map((imageData) => ({
			...imageData,
		}));
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}

	getImageUrls(): string[] {
		return this.slideshow.getImageUrls();
	}

	startSlideshow() {
		this.slideshow.start();
	}

	stopSlideshow() {
		this.slideshow.stop();
	}

	nextImage() {
		return this.slideshow.nextImage();
	}

	previousImage() {
		return this.slideshow.previousImage();
	}

	togglePause() {
		this.slideshow.togglePause();
	}

	applyTransparency() {
		for (const doc of this.slideshow.getAttachedDocuments()) {
			applyTransparency(doc, this.settings);
		}
	}

	applyImageEffects() {
		for (const doc of this.slideshow.getAttachedDocuments()) {
			applyImageEffects(doc, this.settings);
		}
	}
}
