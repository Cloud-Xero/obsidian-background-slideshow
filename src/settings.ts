import {
	type App,
	debounce,
	Menu,
	PluginSettingTab,
	type Setting,
	type SettingDefinition,
	type SettingDefinitionItem,
} from "obsidian";
import type BackgroundSlideshowPlugin from "./main";
import { findVaultFile, findVaultFolder } from "./vault-file";
import { MultiImageSelectModal } from "./ui/image-select-modal";
import { FolderSelectModal } from "./ui/folder-select-modal";

export interface ImageData {
	type: "file" | "folder";
	path: string;
	enabled: boolean;
	theme: "both" | "light" | "dark";
}

export interface BackgroundSlideshowSettings {
	enabled: boolean;
	images: ImageData[];
	duration: number;
	fadeTime: number;
	paneOpacity: number;
	uiOpacity: number;
	tabOpacity: number;
	useRandomImages: boolean;
	shuffleImages: boolean;
	imageBlur: number;
	imageBrightness: number;
	imageEffect: "none" | "slow-zoom";
}

export const DEFAULT_SETTINGS: BackgroundSlideshowSettings = {
	enabled: true,
	images: [],
	duration: 60,
	fadeTime: 5,
	paneOpacity: 0.85,
	uiOpacity: 0.85,
	tabOpacity: 0.85,
	useRandomImages: true,
	shuffleImages: false,
	imageBlur: 0,
	imageBrightness: 1,
	imageEffect: "none",
};

// 選んだ項目のうち、まだ登録されていないパスだけを有効な画像として足す。足した件数を返す
// 新しく足す項目のテーマは既定で「両方」（どちらのテーマでも表示する）
export function appendNewImages(
	images: ImageData[],
	entries: Omit<ImageData, "enabled" | "theme">[],
): number {
	const registered = new Set(images.map((image) => image.path));
	let added = 0;
	for (const { type, path } of entries) {
		if (registered.has(path)) continue;
		registered.add(path);
		images.push({ type, path, enabled: true, theme: "both" });
		added++;
	}
	return added;
}

type SettingKey = keyof BackgroundSlideshowSettings;

const isInRange = (value: unknown, min: number, max: number): boolean =>
	typeof value === "number" &&
	Number.isFinite(value) &&
	value >= min &&
	value <= max;

const isPositive = (value: number): string | void => {
	if (Number.isNaN(value) || value <= 0) return "Enter a number greater than 0";
};

const isOpacity = (value: number): string | void => {
	if (Number.isNaN(value) || value < 0 || value > 1)
		return "Enter a number between 0 and 1";
};

const isBlur = (value: number): string | void => {
	if (!isInRange(value, 0, 20)) return "Enter a number between 0 and 20";
};

const isBrightness = (value: number): string | void => {
	if (!isInRange(value, 0, 2)) return "Enter a number between 0 and 2";
};

// data.json の手編集などで範囲外・非数値が保存値に残っているとき既定値へ戻す。
// 設定画面の validate は入力時にだけ働き、読み込んだ保存値は再検証されない
export function normalizeImageEffectSettings(
	settings: BackgroundSlideshowSettings,
): void {
	if (!isInRange(settings.imageBlur, 0, 20)) {
		settings.imageBlur = DEFAULT_SETTINGS.imageBlur;
	}
	if (!isInRange(settings.imageBrightness, 0, 2)) {
		settings.imageBrightness = DEFAULT_SETTINGS.imageBrightness;
	}
}

const isUrlPath = (path: string): boolean =>
	path.startsWith("http://") || path.startsWith("https://");

export class BackgroundSlideshowSettingTab extends PluginSettingTab {
	plugin: BackgroundSlideshowPlugin;

	// 画像パスの入力が止まってから1回だけ保存してスライドショーを作り直す
	private readonly saveAndRestartDebounced = debounce(
		() => {
			void this.saveAndRestart();
		},
		1000,
		true,
	);

	constructor(app: App, plugin: BackgroundSlideshowPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	hide(): void {
		// 入力直後に閉じても内容が失われないよう、待ち中の保存を即時実行する
		this.saveAndRestartDebounced.run();
		super.hide();
	}

	// 画像の行ごとの見出し。見出しは保存のタイミングでだけ作り直すため、行の Setting を覚えておく
	private imageRows: { index: number; setting: Setting }[] = [];

	private async saveAndRestart(): Promise<void> {
		await this.plugin.saveSettings();
		this.refreshImageHeadings();
		if (this.plugin.settings.enabled) this.plugin.startSlideshow();
	}

	private refreshImageHeadings(): void {
		for (const { index, setting } of this.imageRows) {
			const entry = this.plugin.settings.images[index];
			if (entry) setting.setName(this.imageHeading(entry, index));
		}
	}

	// 見出し: 有効/無効 + 種別 + 名前。Vault に無いローカル画像・フォルダには「Not found」を付ける
	private imageHeading(imageData: ImageData, index: number): string {
		const pathParts = imageData.path.split("/");
		const displayName = pathParts[pathParts.length - 1] || `Image ${index + 1}`;
		const isUrl = isUrlPath(imageData.path);
		const exists =
			imageData.type === "folder"
				? findVaultFolder(this.app, imageData.path) !== null
				: isUrl || findVaultFile(this.app, imageData.path) !== null;
		const notFound = exists ? "" : " (Not found)";
		const kind =
			imageData.type === "folder" ? "Folder" : isUrl ? "URL" : "Local";
		return `${imageData.enabled ? "✓" : "✗"} ${kind} - ${displayName}${notFound}`;
	}

	getSettingDefinitions(): SettingDefinitionItem<SettingKey>[] {
		const settings = this.plugin.settings;
		this.imageRows = [];

		return [
			{
				name: "Enable slideshow",
				desc: "Toggle background image slideshow",
				control: { type: "toggle", key: "enabled" },
			},
			{
				name: "Duration (seconds)",
				desc: "How long each image is displayed",
				control: {
					type: "number",
					key: "duration",
					placeholder: "60",
					defaultValue: DEFAULT_SETTINGS.duration,
					step: "any",
					validate: isPositive,
				},
			},
			{
				name: "Fade time (seconds)",
				desc: "Duration of fade transition between images",
				control: {
					type: "number",
					key: "fadeTime",
					placeholder: "5",
					defaultValue: DEFAULT_SETTINGS.fadeTime,
					step: "any",
					validate: isPositive,
				},
			},
			{
				type: "group",
				heading: "Random images",
				items: [
					{
						name: "Use random images",
						desc: "Use random photos from Lorem Picsum (picsum.photos) instead of manual image paths",
						control: { type: "toggle", key: "useRandomImages" },
					},
				],
			},
			{
				name: "Shuffle images",
				desc: "Play registered images in a shuffled order instead of the listed order",
				visible: () => !this.plugin.settings.useRandomImages,
				control: { type: "toggle", key: "shuffleImages" },
			},
			{
				type: "list",
				heading: "Images",
				emptyState: "No images added yet.",
				visible: () => !this.plugin.settings.useRandomImages,
				items: settings.images.map((imageData, index) =>
					this.imageDefinition(imageData, index),
				),
				onReorder: (oldIndex, newIndex) => {
					const item = this.plugin.settings.images.splice(oldIndex, 1)[0];
					if (item === undefined) return;
					this.plugin.settings.images.splice(newIndex, 0, item);
					void this.saveImagesAndRefresh(true);
				},
				onDelete: (index) => {
					this.plugin.settings.images.splice(index, 1);
					void this.saveImagesAndRefresh(true);
				},
				addItem: {
					name: "Add image",
					action: (el) => this.showAddImageMenu(el),
				},
			},
			{
				type: "group",
				heading: "Image effects",
				items: [
					{
						name: "Image blur",
						desc: "Blur applied to the background image in pixels (0–20)",
						control: {
							type: "number",
							key: "imageBlur",
							placeholder: "0",
							defaultValue: DEFAULT_SETTINGS.imageBlur,
							min: 0,
							max: 20,
							step: "any",
							validate: isBlur,
						},
					},
					{
						name: "Image brightness",
						desc: "Brightness of the background image (0–2)",
						control: {
							type: "number",
							key: "imageBrightness",
							placeholder: "1",
							defaultValue: DEFAULT_SETTINGS.imageBrightness,
							min: 0,
							max: 2,
							step: "any",
							validate: isBrightness,
						},
					},
					{
						name: "Image effect",
						desc: "Effect applied while an image is displayed",
						control: {
							type: "dropdown",
							key: "imageEffect",
							options: { none: "None", "slow-zoom": "Slow zoom" },
							defaultValue: DEFAULT_SETTINGS.imageEffect,
						},
					},
				],
			},
			{
				type: "group",
				heading: "Transparency",
				items: [
					{
						name: "Pane opacity",
						desc: "Opacity of page backgrounds (0–1)",
						control: {
							type: "number",
							key: "paneOpacity",
							placeholder: "0.85",
							defaultValue: DEFAULT_SETTINGS.paneOpacity,
							min: 0,
							max: 1,
							step: "any",
							validate: isOpacity,
						},
					},
					{
						name: "UI opacity",
						desc: "Opacity of UI backgrounds (0–1)",
						control: {
							type: "number",
							key: "uiOpacity",
							placeholder: "0.85",
							defaultValue: DEFAULT_SETTINGS.uiOpacity,
							min: 0,
							max: 1,
							step: "any",
							validate: isOpacity,
						},
					},
					{
						name: "Tab opacity",
						desc: "Opacity of tab backgrounds (0–1)",
						control: {
							type: "number",
							key: "tabOpacity",
							placeholder: "0.85",
							defaultValue: DEFAULT_SETTINGS.tabOpacity,
							min: 0,
							max: 1,
							step: "any",
							validate: isOpacity,
						},
					},
				],
			},
		];
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		(this.plugin.settings as unknown as Record<string, unknown>)[key] = value;
		await this.plugin.saveSettings();
		this.applySideEffects(key as SettingKey);
	}

	// 設定変更に応じてスライドショーや透明度へ反映する
	private applySideEffects(key: SettingKey): void {
		const { settings } = this.plugin;
		switch (key) {
			case "enabled":
				if (settings.enabled) {
					this.plugin.startSlideshow();
				} else {
					this.plugin.stopSlideshow();
				}
				break;
			case "useRandomImages":
				// 画像リストの表示・非表示を切り替える
				this.refreshDomState();
				if (settings.enabled) this.plugin.startSlideshow();
				break;
			case "duration":
			case "fadeTime":
			case "shuffleImages":
			case "imageEffect":
				if (settings.enabled) this.plugin.startSlideshow();
				break;
			case "paneOpacity":
			case "uiOpacity":
			case "tabOpacity":
				if (settings.enabled) this.plugin.applyTransparency();
				break;
			case "imageBlur":
			case "imageBrightness":
				if (settings.enabled) this.plugin.applyImageEffects();
				break;
			default:
				break;
		}
	}

	private imageDefinition(
		imageData: ImageData,
		index: number,
	): SettingDefinition<SettingKey> {
		const placeholderFor = (entry: ImageData) =>
			entry.type === "folder"
				? "path/to/folder"
				: isUrlPath(entry.path)
					? "https://..."
					: "path/to/image.png";

		return {
			name: this.imageHeading(imageData, index),
			render: (setting) => {
				this.imageRows.push({ index, setting });
				setting
					.setName(this.imageHeading(imageData, index))
					.addText((text) =>
						text
							.setPlaceholder(placeholderFor(imageData))
							.setValue(imageData.path)
							.onChange((value) => {
								const entry = this.plugin.settings.images[index];
								if (!entry) return;
								entry.path = value;
								// 見出しは保存時に作り直す（入力中は変えない）
								text.setPlaceholder(placeholderFor(entry));
								this.saveAndRestartDebounced();
							}),
					)
					.addToggle((toggle) =>
						toggle
							.setValue(imageData.enabled)
							.setTooltip(
								imageData.enabled ? "Disable this image" : "Enable this image",
							)
							.onChange(async (value) => {
								const entry = this.plugin.settings.images[index];
								if (entry) entry.enabled = value;
								setting.setName(
									this.imageHeading(
										entry ?? { ...imageData, enabled: value },
										index,
									),
								);
								toggle.setTooltip(
									value ? "Disable this image" : "Enable this image",
								);
								// 待ち中のパス変更があればまとめて反映し、二重に作り直さない
								this.saveAndRestartDebounced.cancel();
								await this.saveAndRestart();
							}),
					)
					.addDropdown((dropdown) =>
						dropdown
							.addOption("both", "Both themes")
							.addOption("light", "Light theme")
							.addOption("dark", "Dark theme")
							.setValue(imageData.theme)
							.onChange(async (value) => {
								const entry = this.plugin.settings.images[index];
								if (entry) entry.theme = value as ImageData["theme"];
								// 待ち中のパス変更があればまとめて反映し、二重に作り直さない
								this.saveAndRestartDebounced.cancel();
								await this.saveAndRestart();
							}),
					);
			},
		};
	}

	// 追加ボタンから Vault の画像・フォルダか URL を選んで追加する
	private showAddImageMenu(el: HTMLElement): void {
		const menu = new Menu();
		menu.addItem((item) =>
			item
				.setTitle("Add image from vault")
				.setIcon("image")
				.onClick(() => {
					new MultiImageSelectModal(
						this.app,
						(files) => {
							// 念のため、登録済みのパスはここでも足さない
							const added = appendNewImages(
								this.plugin.settings.images,
								files.map((file) => ({
									type: "file",
									path: file.path,
								})),
							);
							if (added > 0) void this.saveImagesAndRefresh(true);
						},
						this.plugin.settings.images.map((image) => image.path),
					).open();
				}),
		);
		menu.addItem((item) =>
			item
				.setTitle("Add folder from vault")
				.setIcon("folder")
				.onClick(() => {
					new FolderSelectModal(
						this.app,
						(folder) => {
							const added = appendNewImages(
								this.plugin.settings.images,
								[{ type: "folder", path: folder.path }],
							);
							if (added > 0) void this.saveImagesAndRefresh(true);
						},
						this.plugin.settings.images.map((image) => image.path),
					).open();
				}),
		);
		menu.addItem((item) =>
			item
				.setTitle("Add image URL")
				.setIcon("link")
				.onClick(() => {
					this.plugin.settings.images.push({
						type: "file",
						path: "https://",
						enabled: true,
						theme: "both",
					});
					void this.saveImagesAndRefresh(false);
				}),
		);
		const rect = el.getBoundingClientRect();
		menu.showAtPosition({ x: rect.left, y: rect.bottom });
	}

	// 画像リストの構造が変わったときに保存して画面を組み立て直す
	private async saveImagesAndRefresh(restart: boolean): Promise<void> {
		await this.plugin.saveSettings();
		this.update();
		if (restart && this.plugin.settings.enabled)
			this.plugin.startSlideshow();
	}
}
