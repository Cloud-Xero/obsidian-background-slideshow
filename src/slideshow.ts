import type { App } from "obsidian";
import type { BackgroundSlideshowSettings } from "./settings";
import { loadImage } from "./image-loader";
import {
	collectFolderImages,
	findVaultFile,
	findVaultFolder,
} from "./vault-file";
import { applyTransparency, removeTransparency } from "./transparency";
import { applyImageEffects, removeImageEffects } from "./image-effects";

// 表示中のレイヤーに付けるクラス。不透明度は styles.css 側で切り替え、
// フェードは各レイヤーの transition で行う
export const LAYER_VISIBLE_CLASS = "is-visible";

// slow-zoom 効果。画像ごとに img に付け直し、アニメーションを最初から始める
export const IMAGE_ZOOM_CLASS = "is-zooming";
// 一時停止・非表示の間コンテナに付け、CSS の拡大アニメーションも止める
export const CONTAINER_PAUSED_CLASS = "is-paused";

// Picsum に要求する画像の各辺の範囲。サービス側の上限を超えないよう収める
const PICSUM_MIN_EDGE = 320;
const PICSUM_MAX_EDGE = 5000;
// 画面の情報が取れないときに使う、従来どおりの要求サイズ
const FALLBACK_WIDTH = 1920;
const FALLBACK_HEIGHT = 1080;

// その時点の画面の大きさと画素密度から、Picsum に要求するサイズを計算する。
// 縦長の画面なら縦長の画像を要求する。window や各値が取れないときは
// 従来の固定サイズにフォールバックする
function picsumSize(): { width: number; height: number } {
	const fallback = { width: FALLBACK_WIDTH, height: FALLBACK_HEIGHT };
	if (typeof window === "undefined") return fallback;
	const { innerWidth, innerHeight, devicePixelRatio } = window;
	if (
		typeof innerWidth !== "number" ||
		typeof innerHeight !== "number" ||
		typeof devicePixelRatio !== "number" ||
		!Number.isFinite(innerWidth) ||
		!Number.isFinite(innerHeight) ||
		!Number.isFinite(devicePixelRatio) ||
		innerWidth <= 0 ||
		innerHeight <= 0 ||
		devicePixelRatio <= 0
	) {
		return fallback;
	}
	const rawWidth = Math.max(1, Math.round(innerWidth * devicePixelRatio));
	const rawHeight = Math.max(1, Math.round(innerHeight * devicePixelRatio));
	// 各辺を独立にクランプすると縦横比が画面とずれ、object-fit: cover で
	// ずれた分だけ余計にトリミングされる。両辺に共通の倍率を掛けて範囲に収める。
	// 上限と下限を同時に満たせないほど極端な縦横比では、サービス側の上限を優先する
	const scale = Math.min(
		Math.max(1, PICSUM_MIN_EDGE / Math.min(rawWidth, rawHeight)),
		PICSUM_MAX_EDGE / Math.max(rawWidth, rawHeight),
	);
	return {
		width: Math.round(rawWidth * scale),
		height: Math.round(rawHeight * scale),
	};
}

function generatePicsumUrl(): string {
	const random = Math.floor(Math.random() * 1000);
	const { width, height } = picsumSize();
	return `https://picsum.photos/${width}/${height}?random=${random}`;
}

// ランダム画像モードで覚えておく表示済み URL の最大件数
const RANDOM_HISTORY_LIMIT = 100;

// Fisher-Yates で配列をその場でシャッフルする
function shuffleInPlace<T>(items: T[]): void {
	for (let i = items.length - 1; i > 0; i--) {
		const j = Math.floor(Math.random() * (i + 1));
		const item = items[i];
		items[i] = items[j] as T;
		items[j] = item as T;
	}
}

// 開いている全ウィンドウの document を集める。ポップアウト内の leaf は
// WorkspaceWindow をコンテナとして返すため、leaf 経由で各ウィンドウの
// doc が取れる。leaf が1つも取れないときは activeDocument にフォールバックする
export function collectWorkspaceDocuments(app: App): Document[] {
	const docs = new Set<Document>();
	app.workspace.iterateAllLeaves((leaf) => {
		const doc = leaf.getContainer()?.doc;
		if (doc) docs.add(doc);
	});
	if (docs.size === 0 && typeof activeDocument !== "undefined") {
		docs.add(activeDocument);
	}
	return [...docs];
}

// 添付している document ごとの表示状態。コンテナと2枚のレイヤー、
// どちらのレイヤーを表示しているかを持つ
interface AttachedDocument {
	container: HTMLElement;
	layers: HTMLElement[];
	activeLayerIndex: number;
}

export class Slideshow {
	// 背景を表示している document とその表示状態。
	// メインウィンドウに加えてポップアウトウィンドウにも同じ画像を出す
	private readonly attached = new Map<Document, AttachedDocument>();
	// 表示中の画像の番号（レイヤーとは別に管理する）
	private imageUrls: string[] = [];
	private currentImageIndex = 0;
	private isLoading = false;
	// 停止・再起動のたびに増やし、古い読み込みの完了を無視するために使う
	private generation = 0;
	private timer: number | null = null;
	// 一時停止中は自動切り替えを止めるが、手動の次へ・前へは使える
	private paused = false;
	// 画面に表示されているか。非表示の間はタイマーと画像の切り替えを止め、
	// 開始の要求は表示に戻るまで保留する
	private visible = true;
	// 非表示中に要求された開始。表示に戻ったときに実行する
	private pendingStart = false;

	// 設定オブジェクトは読み込み時に差し替わるため、毎回 getter から最新のものを取る
	constructor(
		private readonly app: App,
		private readonly getSettings: () => BackgroundSlideshowSettings,
	) {}

	private get settings(): BackgroundSlideshowSettings {
		return this.getSettings();
	}

	getImageUrls(): string[] {
		if (this.settings.useRandomImages) {
			// 起動時は1枚目の分だけ作る。以降は切り替えのたびに1件ずつ作る
			return [generatePicsumUrl()];
		}

		const urls: string[] = [];
		// ファイル指定とフォルダ展開で同じ画像が重ならないよう、追加済みの Vault パスを覚えておく
		const seenVaultPaths = new Set<string>();
		// 現在のテーマに合う項目だけを対象にする（"both" はどちらでも表示する）
		const currentTheme = this.app.isDarkMode() ? "dark" : "light";
		for (const imageData of this.settings.images) {
			if (!imageData.enabled) continue;
			if (imageData.theme !== "both" && imageData.theme !== currentTheme)
				continue;

			const imagePath = imageData.path;
			if (imageData.type === "folder") {
				try {
					// フォルダとそのサブフォルダにある画像をパス順に追加する
					const folder = findVaultFolder(this.app, imagePath);
					if (!folder) {
						console.warn(
							"[BackgroundSlideshow] Folder not found in vault, skipping:",
							imagePath,
						);
						continue;
					}
					for (const file of collectFolderImages(folder)) {
						if (seenVaultPaths.has(file.path)) continue;
						seenVaultPaths.add(file.path);
						urls.push(this.app.vault.getResourcePath(file));
					}
				} catch (error) {
					console.warn(
						"[BackgroundSlideshow] Failed to read folder:",
						imagePath,
						error,
					);
				}
			} else if (
				imagePath.startsWith("http://") ||
				imagePath.startsWith("https://")
			) {
				urls.push(imagePath);
			} else {
				try {
					// Vault の外のファイルは読まない。見つからないものは警告して飛ばす
					const file = findVaultFile(this.app, imagePath);
					if (file) {
						if (!seenVaultPaths.has(file.path)) {
							seenVaultPaths.add(file.path);
							urls.push(this.app.vault.getResourcePath(file));
						}
					} else {
						console.warn(
							"[BackgroundSlideshow] Image not found in vault, skipping:",
							imagePath,
						);
					}
				} catch (error) {
					console.warn(
						"[BackgroundSlideshow] Failed to load image:",
						imagePath,
						error,
					);
				}
			}
		}
		return urls;
	}

	start(): void {
		// 一時停止中に再起動しても自動切り替えを再開しないよう、stop() が戻す前に退避する
		const wasPaused = this.paused;
		this.stop();

		// 非表示の間は開始だけ覚えておき、コンテナも最初の画像読み込みも
		// 表示に戻ってから行う
		if (!this.visible) {
			this.pendingStart = true;
			return;
		}

		// 画像が0枚なら、空のコンテナを挿入せずに終える
		const imageUrls = this.getImageUrls();
		if (imageUrls.length === 0) return;
		// シャッフルが有効なら、登録順の一覧を1回だけ並べ替えてから使う
		if (this.settings.shuffleImages) shuffleInPlace(imageUrls);

		this.imageUrls = imageUrls;
		this.currentImageIndex = 0;
		// 一時停止中の再起動なら一時停止を維持する。attachDocument が新しい
		// コンテナに is-paused を付けられるよう、attach より先に paused を戻す
		this.paused = wasPaused;

		// 開いている全ウィンドウに背景を付ける。あとから開くポップアウトは
		// window-open イベントで attachDocument が呼ばれて追いつく
		for (const doc of collectWorkspaceDocuments(this.app)) {
			this.attachDocument(doc);
		}

		// 一時停止を維持したときは切り替えタイマーを張らない
		if (!wasPaused) this.startTimer();
	}

	// スライドショーの表示をその document にも付ける。実行中に呼ぶと、
	// 今表示している画像から同期する。停止中や既に添付済みなら何もしない
	attachDocument(doc: Document): void {
		if (this.attached.has(doc) || !doc.body) return;
		if (this.imageUrls.length === 0) return;

		// 入れ物だけは画面の先頭に入れる必要があるため、作ってから prepend する
		const container = doc.body.createDiv({
			cls: "background-slideshow-container",
		});
		doc.body.prepend(container);

		// slow-zoom: アニメーション時間 = 画像の表示時間 + フェード時間
		if (this.settings.imageEffect === "slow-zoom") {
			container.setCssProps({
				"--background-slideshow-zoom-duration": `${this.settings.duration + this.settings.fadeTime}s`,
			});
		}
		container.toggleClass(
			CONTAINER_PAUSED_CLASS,
			this.paused || !this.visible,
		);

		const layers = [0, 1].map(() => {
			const layer = container.createDiv({
				cls: "background-slideshow-layer",
			});
			layer.createEl("img", { cls: "background-slideshow-image" });
			layer.style.transition = `opacity ${this.settings.fadeTime}s ease-in-out`;
			return layer;
		});

		this.attached.set(doc, { container, layers, activeLayerIndex: 0 });

		// 今表示している画像を、新しく作った表示レイヤーに設定する
		const img = layers[0]?.querySelector("img");
		const currentUrl = this.imageUrls[this.currentImageIndex];
		if (img && currentUrl) {
			img.src = currentUrl;
			this.applyZoomClass(img);
		}
		layers[0]?.addClass(LAYER_VISIBLE_CLASS);

		applyTransparency(doc, this.settings);
		applyImageEffects(doc, this.settings);
	}

	// 表示をその document から外す。ウィンドウが閉じたときと停止時に呼ぶ
	detachDocument(doc: Document): void {
		const state = this.attached.get(doc);
		if (!state) return;
		// 参照を残さないよう先に Map から外してから DOM を片付ける
		this.attached.delete(doc);
		state.container.remove();
		// 閉じかけのウィンドウでは body が取れないことがある
		if (doc.body) {
			removeTransparency(doc);
			removeImageEffects(doc);
		}
	}

	// 添付している document の一覧。透過や画像効果を全ウィンドウに
	// 再適用するときに使う
	getAttachedDocuments(): Document[] {
		return [...this.attached.keys()];
	}

	private startTimer() {
		this.timer = window.setInterval(() => {
			void this.nextSlide();
		}, this.settings.duration * 1000);
	}

	private stopTimer() {
		if (this.timer !== null) {
			window.clearInterval(this.timer);
			this.timer = null;
		}
	}

	// 手動で切り替えたときは、次の自動切り替えまでの時間を数え直す。
	// 一時停止中や非表示の間は作り直さない
	private resetTimer() {
		if (this.paused || !this.visible) return;
		this.stopTimer();
		this.startTimer();
	}

	// 次の画像へ進む。動いていないときや非表示の間は何もしない
	async nextImage(): Promise<void> {
		if (!this.isRunning() || !this.visible) return;
		if (await this.nextSlide()) this.resetTimer();
	}

	// 前の画像へ戻る。動いていないときや非表示の間は何もしない
	async previousImage(): Promise<void> {
		if (!this.isRunning() || !this.visible) return;
		if (await this.previousSlide()) this.resetTimer();
	}

	// 自動切り替えだけを止める・再開する。動いていないときは何もしない。
	// 非表示の間に再開してもタイマーは動かさず、表示に戻ってから再開する
	togglePause(): void {
		if (!this.isRunning()) return;
		this.paused = !this.paused;
		this.updatePausedClass();
		if (this.paused) {
			this.stopTimer();
			// 読み込み中の画像が一時停止直後に切り替わらないよう、進行中の読み込みを無効にする
			this.generation++;
			this.isLoading = false;
		} else if (this.visible) {
			this.startTimer();
		}
	}

	// 画面が見えているかを伝える。非表示に変わったときはタイマーを止め、
	// 表示に戻ったときは保留中の開始か実行中のタイマーを再開する。
	// 手動で一時停止しているときはそのままにする
	setVisible(visible: boolean): void {
		if (this.visible === visible) return;
		this.visible = visible;
		this.updatePausedClass();
		if (!visible) {
			this.stopTimer();
			return;
		}
		if (this.pendingStart) {
			this.start();
		} else if (this.isRunning() && !this.paused && this.timer === null) {
			this.startTimer();
		}
	}

	private isRunning(): boolean {
		return this.attached.size > 0;
	}

	// 手動の一時停止か非表示のどちらかならコンテナに is-paused を付け、
	// CSS の拡大アニメーションも止める。両方解けたら外す
	private updatePausedClass(): void {
		for (const { container } of this.attached.values()) {
			container.toggleClass(
				CONTAINER_PAUSED_CLASS,
				this.paused || !this.visible,
			);
		}
	}

	private async nextSlide(): Promise<boolean> {
		const useRandom = this.settings.useRandomImages;
		if (!useRandom && this.imageUrls.length <= 1) {
			// 切り替える画像が無くても、周期ごとに拡大アニメーションをやり直す
			this.restartActiveImageZoom();
			return false;
		}

		if (useRandom) {
			// 履歴の途中なら履歴内を進み、末尾なら新しい URL を作る
			if (this.currentImageIndex < this.imageUrls.length - 1) {
				const index = this.currentImageIndex + 1;
				return this.switchTo(index, this.imageUrls[index]);
			}
			return this.switchTo(null, generatePicsumUrl());
		}

		const index = (this.currentImageIndex + 1) % this.imageUrls.length;
		return this.switchTo(index, this.imageUrls[index]);
	}

	private async previousSlide(): Promise<boolean> {
		const useRandom = this.settings.useRandomImages;
		if (!useRandom && this.imageUrls.length <= 1) {
			this.restartActiveImageZoom();
			return false;
		}

		if (useRandom) {
			// 履歴の先頭ではこれ以上戻れない
			if (this.currentImageIndex <= 0) return false;
			const index = this.currentImageIndex - 1;
			return this.switchTo(index, this.imageUrls[index]);
		}

		const index =
			(this.currentImageIndex - 1 + this.imageUrls.length) %
			this.imageUrls.length;
		return this.switchTo(index, this.imageUrls[index]);
	}

	// index は表示する画像の番号。null は履歴に無い新しい URL（ランダム画像）を表す
	private async switchTo(
		index: number | null,
		url: string | undefined,
	): Promise<boolean> {
		if (!url) return false;
		if (!(await this.showImage(url))) return false;

		if (index === null) {
			// 表示できた URL だけを履歴に足し、上限を超えた分は古い方から捨てる
			this.imageUrls.push(url);
			if (this.imageUrls.length > RANDOM_HISTORY_LIMIT) {
				this.imageUrls.shift();
			}
			this.currentImageIndex = this.imageUrls.length - 1;
		} else {
			this.currentImageIndex = index;
		}
		return true;
	}

	// 次のレイヤーに読み込んでからフェードで切り替える。添付している全 document に
	// 同じ URL を読み込ませ、読み込めた document だけ切り替える。切り替えたら true
	private async showImage(url: string): Promise<boolean> {
		// 前回の読み込みがまだ終わっていなければ、この回は何もしない
		if (this.isLoading) return false;
		if (this.attached.size === 0) return false;

		const generation = this.generation;
		this.isLoading = true;
		// 同じ URL を各ウィンドウに並列で読み込ませる。同じ URL のため
		// 2回目以降はブラウザのキャッシュが効く
		const results = await Promise.all(
			[...this.attached.values()].map(async (state) => {
				const nextLayerIndex = 1 - state.activeLayerIndex;
				const img = state.layers[nextLayerIndex]?.querySelector("img");
				const loaded = img ? await loadImage(img, url) : false;
				return { state, nextLayerIndex, img, loaded };
			}),
		);

		// 読み込み中に停止・再起動された場合は、古い処理から画面を触らない
		if (generation !== this.generation) return false;
		this.isLoading = false;

		let switched = false;
		for (const { state, nextLayerIndex, img, loaded } of results) {
			// 読み込めなかった document は今の画像を表示し続ける。
			// 次の切り替えで新しい URL を読み込むので自然に同期し直す
			if (!loaded || !img) continue;
			const currentLayer = state.layers[state.activeLayerIndex];
			const nextLayer = state.layers[nextLayerIndex];
			if (!currentLayer || !nextLayer) continue;
			currentLayer.removeClass(LAYER_VISIBLE_CLASS);
			nextLayer.addClass(LAYER_VISIBLE_CLASS);
			this.applyZoomClass(img);
			state.activeLayerIndex = nextLayerIndex;
			switched = true;
		}
		if (!switched) {
			// どのウィンドウでも読み込めなかったらこの回は見送る
			console.warn("[BackgroundSlideshow] Failed to load image:", url);
		}
		return switched;
	}

	// 表示中の画像の拡大アニメーションを最初からやり直す。
	// 画像が1枚だけで切り替えが起きないときに、タイマーの周期から呼ぶ
	private restartActiveImageZoom(): void {
		for (const state of this.attached.values()) {
			const img =
				state.layers[state.activeLayerIndex]?.querySelector("img");
			if (img) this.applyZoomClass(img);
		}
	}

	// slow-zoom が有効ならクラスを外して付け直し、reflow でアニメーションを
	// 画像ごとに最初から始める。is-visible には紐付けない。フェードアウト中も
	// 画像は拡大したままにする必要があるため
	private applyZoomClass(img: HTMLElement): void {
		if (this.settings.imageEffect !== "slow-zoom") return;
		img.removeClass(IMAGE_ZOOM_CLASS);
		void img.offsetWidth;
		img.addClass(IMAGE_ZOOM_CLASS);
	}

	stop(): void {
		this.generation++;
		this.isLoading = false;
		this.paused = false;
		this.pendingStart = false;
		this.stopTimer();

		// 添付している全ウィンドウから背景と透過を外す
		for (const doc of [...this.attached.keys()]) {
			this.detachDocument(doc);
		}

		this.imageUrls = [];
	}
}
