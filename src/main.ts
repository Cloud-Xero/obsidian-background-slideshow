import { debounce, Plugin } from "obsidian";
import {
	type BackgroundSlideshowSettings,
	type ImageData,
	DEFAULT_SETTINGS,
	BackgroundSlideshowSettingTab,
	normalizeImageEffectSettings,
} from "./settings";
import { Slideshow } from "./slideshow";
import { applyTransparency, isTransparencyActive } from "./transparency";
import { applyImageEffects } from "./image-effects";
import { isPathWithinFolder } from "./vault-file";

export default class BackgroundSlideshowPlugin extends Plugin {
	settings: BackgroundSlideshowSettings;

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

	async onload() {
		await this.loadSettings();

		this.addSettingTab(new BackgroundSlideshowSettingTab(this.app, this));

		// テーマや CSS が変わったとき、透過を適用している間だけ新しい色で作り直す
		this.registerEvent(
			this.app.workspace.on("css-change", () => {
				if (isTransparencyActive()) {
					this.applyTransparency();
				}
			}),
		);

		this.app.workspace.onLayoutReady(() => {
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
		this.stopSlideshow();
	}

	// 指定したフォルダの中身の追加・削除・改名を追い、変わったらスライドショーを作り直す
	private registerVaultEvents(): void {
		const restartIfFolderChanged = (paths: string[]) => {
			const folderPaths = this.settings.images
				.filter((image) => image.enabled && image.type === "folder")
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
				}),
			);
			await this.saveSettings();
		}

		// 既存設定のマイグレーション（type の無い項目 → type: "file"）
		// 保存データには type が無い項目が残るため、ここでは部分的な型として扱う
		const loadedImages = this.settings.images as Partial<ImageData>[];
		if (loadedImages.some((imageData) => imageData?.type === undefined)) {
			this.settings.images = loadedImages
				// null などオブジェクトでない要素が混ざっていても落ちないよう除く
				.filter((imageData) => imageData && typeof imageData === "object")
				.map((imageData) => ({
					type: imageData.type ?? "file",
					path: imageData.path ?? "",
					enabled: imageData.enabled ?? true,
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
		applyTransparency(this.settings);
	}

	applyImageEffects() {
		applyImageEffects(this.settings);
	}
}
