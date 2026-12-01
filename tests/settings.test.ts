import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	TFile,
	TFolder,
	type App,
	type Setting,
	type SettingGroup,
} from "obsidian";
import type BackgroundSlideshowPlugin from "../src/main";
import {
	appendNewImages,
	BackgroundSlideshowSettingTab,
	DEFAULT_SETTINGS,
	type BackgroundSlideshowSettings,
	type ImageData,
} from "../src/settings";

type ChangeHandler<T> = (value: T) => unknown;

// render() が使う分だけを持つ、Setting と各コンポーネントの簡易版
class FakeText {
	value = "";
	placeholder = "";
	handler: ChangeHandler<string> | null = null;
	setValue(value: string) {
		this.value = value;
		return this;
	}
	setPlaceholder(placeholder: string) {
		this.placeholder = placeholder;
		return this;
	}
	onChange(handler: ChangeHandler<string>) {
		this.handler = handler;
		return this;
	}
	// ユーザーが入力欄に打ち込んだときと同じく、値を変えて onChange を呼ぶ
	input(value: string) {
		this.value = value;
		void this.handler?.(value);
	}
}

class FakeToggle {
	value = false;
	tooltip = "";
	handler: ChangeHandler<boolean> | null = null;
	setValue(value: boolean) {
		this.value = value;
		return this;
	}
	setTooltip(tooltip: string) {
		this.tooltip = tooltip;
		return this;
	}
	onChange(handler: ChangeHandler<boolean>) {
		this.handler = handler;
		return this;
	}
	async click(value: boolean) {
		this.value = value;
		await this.handler?.(value);
	}
}

class FakeDropdown {
	value = "";
	options: { value: string; display: string }[] = [];
	handler: ChangeHandler<string> | null = null;
	addOption(value: string, display: string) {
		this.options.push({ value, display });
		return this;
	}
	setValue(value: string) {
		this.value = value;
		return this;
	}
	onChange(handler: ChangeHandler<string>) {
		this.handler = handler;
		return this;
	}
	// ユーザーが選択肢を選んだときと同じく、値を変えて onChange を呼ぶ
	async select(value: string) {
		this.value = value;
		await this.handler?.(value);
	}
}

class FakeSetting {
	name = "";
	text = new FakeText();
	toggle = new FakeToggle();
	dropdown = new FakeDropdown();
	setName(name: string) {
		this.name = name;
		return this;
	}
	addText(cb: (text: FakeText) => unknown) {
		cb(this.text);
		return this;
	}
	addToggle(cb: (toggle: FakeToggle) => unknown) {
		cb(this.toggle);
		return this;
	}
	addDropdown(cb: (dropdown: FakeDropdown) => unknown) {
		cb(this.dropdown);
		return this;
	}
}

// Vault にあるファイル・フォルダの一覧。ここに無いものは「Not found」になる
const vaultPaths = ["images/red.png", "images/green.png", "images/blue.png"];
const vaultFolderPaths = ["images"];
const fakeApp = {
	vault: {
		getAbstractFileByPath: (path: string) => {
			if (!vaultPaths.includes(path)) return null;
			const file = new TFile();
			file.path = path;
			return file;
		},
		getFolderByPath: (path: string) => {
			if (!vaultFolderPaths.includes(path)) return null;
			const folder = new TFolder();
			folder.path = path;
			return folder;
		},
	},
} as unknown as App;

const setup = (
	images: ImageData[],
	overrides: Partial<BackgroundSlideshowSettings> = {},
) => {
	const settings: BackgroundSlideshowSettings = {
		...DEFAULT_SETTINGS,
		useRandomImages: false,
		...overrides,
		images,
	};
	const plugin = {
		settings,
		saveSettings: vi.fn(async () => {}),
		startSlideshow: vi.fn(),
		applyImageEffects: vi.fn(),
	};
	const tab = new BackgroundSlideshowSettingTab(
		fakeApp,
		plugin as unknown as BackgroundSlideshowPlugin,
	);

	// 画像リストの1行目を組み立てる
	const list = tab
		.getSettingDefinitions()
		.find((item) => "type" in item && item.type === "list");
	if (!list || !("items" in list)) throw new Error("画像リストが見つかりません");
	const row = list.items?.[0];
	if (!row || !("render" in row) || !row.render) {
		throw new Error("画像の行が見つかりません");
	}
	const setting = new FakeSetting();
	// render() は group を使わないので空のオブジェクトを渡す
	row.render(setting as unknown as Setting, {} as SettingGroup);

	return { plugin, tab, setting };
};

describe("画像パスの入力", () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("連続して入力しても、入力が止まるまで保存もスライドショーの作り直しもしない", async () => {
		const { plugin, setting } = setup([{ type: "file", path: "", enabled: true, theme: "both" }]);

		for (const value of ["i", "im", "img", "img/", "img/a.png"]) {
			setting.text.input(value);
			await vi.advanceTimersByTimeAsync(100);
		}

		expect(plugin.settings.images[0]?.path).toBe("img/a.png");
		expect(plugin.saveSettings).not.toHaveBeenCalled();
		expect(plugin.startSlideshow).not.toHaveBeenCalled();
	});

	it("最後の入力から1秒たつと、1回だけ保存してスライドショーを作り直す", async () => {
		const { plugin, setting } = setup([{ type: "file", path: "", enabled: true, theme: "both" }]);

		setting.text.input("a");
		setting.text.input("a.png");
		await vi.advanceTimersByTimeAsync(999);
		expect(plugin.saveSettings).not.toHaveBeenCalled();

		await vi.advanceTimersByTimeAsync(1);
		expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
		expect(plugin.startSlideshow).toHaveBeenCalledTimes(1);
	});

	it("入力のたびに待ち時間が延びる", async () => {
		const { plugin, setting } = setup([{ type: "file", path: "", enabled: true, theme: "both" }]);

		setting.text.input("a");
		await vi.advanceTimersByTimeAsync(600);
		setting.text.input("ab");
		await vi.advanceTimersByTimeAsync(600);
		expect(plugin.saveSettings).not.toHaveBeenCalled();

		await vi.advanceTimersByTimeAsync(400);
		expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
	});

	it("スライドショーが無効なら、保存だけしてスライドショーは作り直さない", async () => {
		const { plugin, setting } = setup([{ type: "file", path: "", enabled: true, theme: "both" }], {
			enabled: false,
		});

		setting.text.input("a.png");
		await vi.advanceTimersByTimeAsync(1000);

		expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
		expect(plugin.startSlideshow).not.toHaveBeenCalled();
	});

	it("プレースホルダーは入力に合わせてすぐ変わり、見出しは保存されるまで変わらない", async () => {
		const { setting } = setup([{ type: "file", path: "images/red.png", enabled: true, theme: "both" }]);
		expect(setting.name).toBe("✓ Local - red.png");
		expect(setting.text.placeholder).toBe("path/to/image.png");

		setting.text.input("https://example.com/blue.jpg");
		expect(setting.text.placeholder).toBe("https://...");
		expect(setting.name).toBe("✓ Local - red.png");

		await vi.advanceTimersByTimeAsync(1000);
		expect(setting.name).toBe("✓ URL - blue.jpg");
	});
});

describe("画像の見出しの Not found 表示", () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("Vault に無いローカル画像の見出しには Not found が付く", () => {
		const { setting } = setup([{ type: "file", path: "images/missing.png", enabled: true, theme: "both" }]);

		expect(setting.name).toBe("✓ Local - missing.png (Not found)");
	});

	it("Vault にあるローカル画像と URL の画像には Not found が付かない", () => {
		const local = setup([{ type: "file", path: "images/red.png", enabled: true, theme: "both" }]).setting;
		const url = setup([{ type: "file", path: "https://example.com/blue.jpg", enabled: true, theme: "both" }])
			.setting;

		expect(local.name).toBe("✓ Local - red.png");
		expect(url.name).toBe("✓ URL - blue.jpg");
	});

	it("存在しないパスを直して保存すると、見出しの Not found が消える", async () => {
		const { setting } = setup([{ type: "file", path: "images/missing.png", enabled: true, theme: "both" }]);

		setting.text.input("images/red.png");
		expect(setting.name).toBe("✓ Local - missing.png (Not found)");

		await vi.advanceTimersByTimeAsync(1000);
		expect(setting.name).toBe("✓ Local - red.png");
	});
});

describe("フォルダの見出し", () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("フォルダの項目は Folder と表示し、プレースホルダーはフォルダ用になる", () => {
		const { setting } = setup([
			{ type: "folder", path: "images", enabled: true, theme: "both" },
		]);

		expect(setting.name).toBe("✓ Folder - images");
		expect(setting.text.placeholder).toBe("path/to/folder");
	});

	it("Vault に無いフォルダの見出しには Not found が付く", () => {
		const { setting } = setup([
			{ type: "folder", path: "missing", enabled: true, theme: "both" },
		]);

		expect(setting.name).toBe("✓ Folder - missing (Not found)");
	});
});

describe("設定画面を閉じたとき", () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("待ち中の保存があれば、1秒を待たずにすぐ保存する", async () => {
		const { plugin, tab, setting } = setup([{ type: "file", path: "", enabled: true, theme: "both" }]);

		setting.text.input("a.png");
		tab.hide();
		await vi.advanceTimersByTimeAsync(0);

		expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
		expect(plugin.startSlideshow).toHaveBeenCalledTimes(1);

		// 待ち中の分はもう消化しているので、1秒後に二重に保存しない
		await vi.advanceTimersByTimeAsync(1000);
		expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
	});

	it("待ち中の保存がなければ、何もしない", async () => {
		const { plugin, tab } = setup([{ type: "file", path: "a.png", enabled: true, theme: "both" }]);

		tab.hide();
		await vi.advanceTimersByTimeAsync(1000);

		expect(plugin.saveSettings).not.toHaveBeenCalled();
		expect(plugin.startSlideshow).not.toHaveBeenCalled();
	});
});

describe("画像の有効・無効のトグル", () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("切り替えるとすぐ保存し、見出しの ✓ / ✗ も変わる", async () => {
		const { plugin, setting } = setup([{ type: "file", path: "images/red.png", enabled: true, theme: "both" }]);

		await setting.toggle.click(false);

		expect(plugin.settings.images[0]?.enabled).toBe(false);
		expect(setting.name).toBe("✗ Local - red.png");
		expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
		expect(plugin.startSlideshow).toHaveBeenCalledTimes(1);
	});

	it("行の削除直後など index にデータが無いときも、見出しは切替後の値で描く", async () => {
		const { plugin, setting } = setup([
			{ type: "file", path: "images/red.png", enabled: true, theme: "both" },
		]);

		// 並び替え・削除の直後のように、index の要素が無い状態で切り替える
		plugin.settings.images.splice(0, 1);
		await setting.toggle.click(false);

		expect(setting.name).toBe("✗ Local - red.png");
	});

	it("パスの入力直後に切り替えても、保存と作り直しは1回だけ", async () => {
		const { plugin, setting } = setup([{ type: "file", path: "", enabled: true, theme: "both" }]);

		setting.text.input("images/red.png");
		await setting.toggle.click(false);
		await vi.advanceTimersByTimeAsync(1000);

		expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
		expect(plugin.startSlideshow).toHaveBeenCalledTimes(1);
		// パスの変更もトグルの保存に含まれている
		expect(plugin.settings.images[0]).toEqual({
			type: "file",
			path: "images/red.png",
			enabled: false,
			theme: "both",
		});
		expect(setting.name).toBe("✗ Local - red.png");
	});
});

describe("画像ごとのテーマ選択（theme ドロップダウン）", () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("Both themes / Light theme / Dark theme の3択で、保存済みの値が選ばれている", () => {
		const { setting } = setup([
			{ type: "file", path: "images/red.png", enabled: true, theme: "dark" },
		]);

		expect(setting.dropdown.options).toEqual([
			{ value: "both", display: "Both themes" },
			{ value: "light", display: "Light theme" },
			{ value: "dark", display: "Dark theme" },
		]);
		expect(setting.dropdown.value).toBe("dark");
	});

	it("選び直すと値を更新してすぐ保存し、スライドショーを作り直す", async () => {
		const { plugin, setting } = setup([
			{ type: "file", path: "images/red.png", enabled: true, theme: "both" },
		]);

		await setting.dropdown.select("light");

		expect(plugin.settings.images[0]?.theme).toBe("light");
		expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
		expect(plugin.startSlideshow).toHaveBeenCalledTimes(1);
	});

	it("パスの入力直後に選び直しても、保存と作り直しは1回だけ", async () => {
		const { plugin, setting } = setup([
			{ type: "file", path: "", enabled: true, theme: "both" },
		]);

		setting.text.input("images/red.png");
		await setting.dropdown.select("dark");
		await vi.advanceTimersByTimeAsync(1000);

		expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
		expect(plugin.startSlideshow).toHaveBeenCalledTimes(1);
		// パスの変更もテーマの保存に含まれている
		expect(plugin.settings.images[0]).toEqual({
			type: "file",
			path: "images/red.png",
			enabled: true,
			theme: "dark",
		});
	});
});

describe("Vault から選んだ画像の追加（appendNewImages）", () => {
	it("登録済みのパスは足さず、新しいパスだけを有効な状態で足す", () => {
		const images: ImageData[] = [
			{ type: "file", path: "images/red.png", enabled: false, theme: "both" },
		];

		const added = appendNewImages(images, [
			{ type: "file", path: "images/red.png" },
			{ type: "file", path: "images/blue.png" },
		]);

		expect(added).toBe(1);
		expect(images).toEqual([
			{ type: "file", path: "images/red.png", enabled: false, theme: "both" },
			{ type: "file", path: "images/blue.png", enabled: true, theme: "both" },
		]);
	});

	it("同じパスを一度に複数渡しても1件だけ足す", () => {
		const images: ImageData[] = [];

		const added = appendNewImages(images, [
			{ type: "file", path: "a.png" },
			{ type: "file", path: "a.png" },
			{ type: "file", path: "b.png" },
		]);

		expect(added).toBe(2);
		expect(images.map((image) => image.path)).toEqual(["a.png", "b.png"]);
	});

	it("同じ画像をもう一度追加しても、画像リストに重複が増えない", () => {
		const images: ImageData[] = [];

		appendNewImages(images, [{ type: "file", path: "a.png" }]);
		const added = appendNewImages(images, [{ type: "file", path: "a.png" }]);

		expect(added).toBe(0);
		expect(images).toHaveLength(1);
	});

	it("フォルダの項目を種別付きで足せる", () => {
		const images: ImageData[] = [];

		const added = appendNewImages(images, [
			{ type: "folder", path: "images" },
		]);

		expect(added).toBe(1);
		expect(images).toEqual([
			{ type: "folder", path: "images", enabled: true, theme: "both" },
		]);
	});
});

describe("ランダム画像の設定（useRandomImages）", () => {
	// refreshDomState は Obsidian 本体の機能なので、モックには無い。呼ばれたかだけ見る
	const setupTab = (enabled: boolean, useRandomImages: boolean) => {
		const { plugin, tab } = setup([{ type: "file", path: "a.png", enabled: true, theme: "both" }], {
			enabled,
			useRandomImages,
		});
		const refreshDomState = vi.fn();
		(tab as unknown as { refreshDomState: () => void }).refreshDomState =
			refreshDomState;
		return { plugin, tab, refreshDomState };
	};

	const findImageList = (tab: BackgroundSlideshowSettingTab) =>
		tab
			.getSettingDefinitions()
			.find((item) => "type" in item && item.type === "list");

	it("オフなら画像リストを表示し、オンなら隠す", () => {
		const { plugin, tab } = setupTab(true, false);
		const visible = () => {
			const list = findImageList(tab);
			const fn = list && "visible" in list ? list.visible : undefined;
			return typeof fn === "function" ? fn() : null;
		};

		expect(visible()).toBe(true);

		plugin.settings.useRandomImages = true;
		expect(visible()).toBe(false);
	});

	it("切り替えると保存し、画面を更新して、スライドショーを作り直す", async () => {
		const { plugin, tab, refreshDomState } = setupTab(true, false);

		await tab.setControlValue("useRandomImages", true);

		expect(plugin.settings.useRandomImages).toBe(true);
		expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
		expect(refreshDomState).toHaveBeenCalledTimes(1);
		expect(plugin.startSlideshow).toHaveBeenCalledTimes(1);
	});

	it("スライドショーが無効なら、保存と画面更新だけして作り直さない", async () => {
		const { plugin, tab, refreshDomState } = setupTab(false, false);

		await tab.setControlValue("useRandomImages", true);

		expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
		expect(refreshDomState).toHaveBeenCalledTimes(1);
		expect(plugin.startSlideshow).not.toHaveBeenCalled();
	});
});

describe("シャッフルの設定（shuffleImages）", () => {
	const findShuffleItem = (tab: BackgroundSlideshowSettingTab) =>
		tab
			.getSettingDefinitions()
			.find((item) => "name" in item && item.name === "Shuffle images");

	it("Shuffle images の設定項目があり、手動モードのときだけ表示する", () => {
		const { plugin, tab } = setup(
			[{ type: "file", path: "a.png", enabled: true, theme: "both" }],
			{ useRandomImages: false },
		);
		const item = findShuffleItem(tab);
		if (!item || !("visible" in item) || typeof item.visible !== "function") {
			throw new Error("Shuffle images の設定項目が見つかりません");
		}

		expect(item.visible()).toBe(true);
		plugin.settings.useRandomImages = true;
		expect(item.visible()).toBe(false);
	});

	it("切り替えると保存し、スライドショーを作り直す", async () => {
		const { plugin, tab } = setup(
			[{ type: "file", path: "a.png", enabled: true, theme: "both" }],
			{ enabled: true, useRandomImages: false },
		);

		await tab.setControlValue("shuffleImages", true);

		expect(plugin.settings.shuffleImages).toBe(true);
		expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
		expect(plugin.startSlideshow).toHaveBeenCalledTimes(1);
	});

	it("スライドショーが無効なら、保存だけして作り直さない", async () => {
		const { plugin, tab } = setup(
			[{ type: "file", path: "a.png", enabled: true, theme: "both" }],
			{ enabled: false, useRandomImages: false },
		);

		await tab.setControlValue("shuffleImages", true);

		expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
		expect(plugin.startSlideshow).not.toHaveBeenCalled();
	});
});

describe("画像効果の設定（Image effects）", () => {
	const numberControlOf = (name: string) => {
		const { tab } = setup([{ type: "file", path: "a.png", enabled: true, theme: "both" }]);
		const group = tab
			.getSettingDefinitions()
			.find(
				(item) =>
					"type" in item &&
					item.type === "group" &&
					item.heading === "Image effects",
			);
		if (!group || !("items" in group) || !group.items) {
			throw new Error("Image effects グループが見つかりません");
		}
		const item = group.items.find((i) => "name" in i && i.name === name);
		if (!item || !("control" in item)) {
			throw new Error(`${name} の設定項目が見つかりません`);
		}
		const control = item.control;
		if (!control || control.type !== "number") {
			throw new Error(`${name} は数値入力ではありません`);
		}
		return control;
	};

	it("Image blur と Image brightness の設定項目があり、範囲は 0–20 と 0–2", () => {
		const blur = numberControlOf("Image blur");
		const brightness = numberControlOf("Image brightness");

		expect([blur.min, blur.max]).toEqual([0, 20]);
		expect([brightness.min, brightness.max]).toEqual([0, 2]);
	});

	it("ぼかしは 0 と 20 を受け付け、範囲外と数値でない値はエラーを返す", () => {
		const validate = numberControlOf("Image blur").validate;
		if (!validate) throw new Error("validate がありません");

		expect(validate(0)).toBeUndefined();
		expect(validate(20)).toBeUndefined();
		expect(validate(-1)).toBe("Enter a number between 0 and 20");
		expect(validate(21)).toBe("Enter a number between 0 and 20");
		expect(validate(Number.NaN)).toBe(
			"Enter a number between 0 and 20",
		);
	});

	it("明るさは 0 と 2 を受け付け、範囲外と数値でない値はエラーを返す", () => {
		const validate = numberControlOf("Image brightness").validate;
		if (!validate) throw new Error("validate がありません");

		expect(validate(0)).toBeUndefined();
		expect(validate(2)).toBeUndefined();
		expect(validate(-0.1)).toBe("Enter a number between 0 and 2");
		expect(validate(2.1)).toBe("Enter a number between 0 and 2");
		expect(validate(Number.NaN)).toBe("Enter a number between 0 and 2");
	});

	it("値を変えると保存し、表示中のスライドショーにすぐ反映する", async () => {
		const { plugin, tab } = setup([{ type: "file", path: "a.png", enabled: true, theme: "both" }], {
			enabled: true,
		});

		await tab.setControlValue("imageBlur", 10);
		expect(plugin.settings.imageBlur).toBe(10);
		await tab.setControlValue("imageBrightness", 0.5);
		expect(plugin.settings.imageBrightness).toBe(0.5);

		expect(plugin.saveSettings).toHaveBeenCalledTimes(2);
		expect(plugin.applyImageEffects).toHaveBeenCalledTimes(2);
	});

	it("スライドショーが無効なら、保存だけして反映はしない", async () => {
		const { plugin, tab } = setup([{ type: "file", path: "a.png", enabled: true, theme: "both" }], {
			enabled: false,
		});

		await tab.setControlValue("imageBlur", 10);

		expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
		expect(plugin.applyImageEffects).not.toHaveBeenCalled();
	});
});

describe("画像効果の選択 (imageEffect)", () => {
	const findEffectItem = (tab: BackgroundSlideshowSettingTab) => {
		const group = tab
			.getSettingDefinitions()
			.find(
				(item) =>
					"type" in item &&
					item.type === "group" &&
					item.heading === "Image effects",
			);
		if (!group || !("items" in group) || !group.items) {
			throw new Error("Image effects グループが見つかりません");
		}
		return group.items.find((i) => "name" in i && i.name === "Image effect");
	};

	it("Image effects グループに None / Slow zoom のドロップダウンがあり、既定値は none", () => {
		const { tab } = setup([{ type: "file", path: "a.png", enabled: true, theme: "both" }]);
		const item = findEffectItem(tab);
		if (!item || !("control" in item)) throw new Error("Image effect 設定項目が見つかりません");
		const control = item.control;
		if (!control || control.type !== "dropdown") {
			throw new Error("Image effect は dropdown ではありません");
		}

		expect(control.options).toEqual({
			none: "None",
			"slow-zoom": "Slow zoom",
		});
		expect(DEFAULT_SETTINGS.imageEffect).toBe("none");
	});

	it("値を変えると保存し、スライドショーを再起動する", async () => {
		const { plugin, tab } = setup([{ type: "file", path: "a.png", enabled: true, theme: "both" }], {
			enabled: true,
		});

		await tab.setControlValue("imageEffect", "slow-zoom");

		expect(plugin.settings.imageEffect).toBe("slow-zoom");
		expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
		expect(plugin.startSlideshow).toHaveBeenCalledTimes(1);
	});

	it("スライドショーが無効なら、値を変えても保存だけする", async () => {
		const { plugin, tab } = setup([{ type: "file", path: "a.png", enabled: true, theme: "both" }], {
			enabled: false,
		});

		await tab.setControlValue("imageEffect", "slow-zoom");

		expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
		expect(plugin.startSlideshow).not.toHaveBeenCalled();
	});
});
