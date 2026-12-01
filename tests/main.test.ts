import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import {
	TFile,
	TFolder,
	type App,
	type PluginManifest,
	type TAbstractFile,
} from "obsidian";
import BackgroundSlideshowPlugin from "../src/main";
import {
	CONTAINER_PAUSED_CLASS,
	IMAGE_ZOOM_CLASS,
	LAYER_VISIBLE_CLASS,
} from "../src/slideshow";
import { loadImage } from "../src/image-loader";
import { DEFAULT_SETTINGS, type ImageData } from "../src/settings";

// 画像の読み込みはテストから完了・失敗を操作できるように差し替える
vi.mock("../src/image-loader", () => ({ loadImage: vi.fn() }));

// Vault に存在するファイルとして扱う TFile を作る
const makeFile = (path: string): TFile => {
	const file = new TFile();
	file.path = path;
	file.extension = path.split(".").pop() ?? "";
	return file;
};

// Vault に存在するフォルダとして扱う TFolder を作る
const makeFolder = (path: string, children: TAbstractFile[] = []): TFolder => {
	const folder = new TFolder();
	folder.path = path;
	folder.children = children;
	return folder;
};

interface FakeVaultOptions {
	files?: TFile[];
	folders?: TFolder[];
	// このパスを調べると例外を投げる（想定外のエラーの再現用）
	throwOn?: string[];
	// このフォルダパスを調べると例外を投げる（フォルダ読み込み時の想定外のエラーの再現用）
	throwOnFolder?: string[];
	// 現在のテーマ。テストから app.darkMode を書き換えて切り替えられる
	darkMode?: boolean;
	// 開いているウィンドウの document。省略時は stubDom が作ったものを使う
	docs?: FakeDocument[];
}

const createPlugin = (options: FakeVaultOptions = {}) => {
	const files = new Map((options.files ?? []).map((f) => [f.path, f]));
	const folders = new Map((options.folders ?? []).map((f) => [f.path, f]));
	const throwOn = options.throwOn ?? [];
	const throwOnFolder = options.throwOnFolder ?? [];
	const app = {
		// テストから現在テーマを切り替えられるよう、値は公開フィールドに持つ
		darkMode: options.darkMode ?? false,
		vault: {
			getAbstractFileByPath: (path: string) => {
				if (throwOn.includes(path)) throw new Error("boom");
				return files.get(path) ?? folders.get(path) ?? null;
			},
			getFolderByPath: (path: string) => {
				if (throwOnFolder.includes(path)) throw new Error("boom");
				return folders.get(path) ?? null;
			},
			getAllFolders: () => [...folders.values()],
			on: vi.fn(() => ({})),
			getResourcePath: (file: TFile) => `app://local/${file.path}`,
		},
		workspace: {
			on: vi.fn(() => ({})),
			onLayoutReady: vi.fn(),
			// ポップアウトを含む全ウィンドウの leaf を列挙する。
			// getContainer() は各 leaf が属するウィンドウを返し、doc を持つ
			iterateAllLeaves: (cb: (leaf: unknown) => void) => {
				for (const doc of options.docs ?? stubbedDocs) {
					cb({ getContainer: () => ({ doc }) });
				}
			},
		},
	} as unknown as App;
	// Obsidian の App.isDarkMode と同じく、今のテーマを返す
	app.isDarkMode = () =>
		(app as unknown as { darkMode: boolean }).darkMode;
	return new BackgroundSlideshowPlugin(app, {} as PluginManifest);
};

describe("loadSettings", () => {
	it("保存データが無いときはデフォルト値になる", async () => {
		const plugin = createPlugin();
		vi.spyOn(plugin, "loadData").mockResolvedValue(null);

		await plugin.loadSettings();

		expect(plugin.settings.enabled).toBe(true);
		expect(plugin.settings.duration).toBe(60);
		expect(plugin.settings.images).toEqual([]);
	});

	it("旧形式（文字列の配列）の画像リストをオブジェクトの配列に移行して保存する", async () => {
		const plugin = createPlugin();
		vi.spyOn(plugin, "loadData").mockResolvedValue({
			images: ["a.png", "https://example.com/b.jpg"],
		});
		const saveData = vi.spyOn(plugin, "saveData").mockResolvedValue();

		await plugin.loadSettings();

		const expected: ImageData[] = [
			{ type: "file", path: "a.png", enabled: true, theme: "both" },
			{
				type: "file",
				path: "https://example.com/b.jpg",
				enabled: true,
				theme: "both",
			},
		];
		expect(plugin.settings.images).toEqual(expected);
		expect(saveData).toHaveBeenCalledTimes(1);
	});

	it("旧キー useUnsplashRandom の値を useRandomImages に移し、旧キーを消して保存する", async () => {
		const plugin = createPlugin();
		vi.spyOn(plugin, "loadData").mockResolvedValue({ useUnsplashRandom: false });
		const saveData = vi.spyOn(plugin, "saveData").mockResolvedValue();

		await plugin.loadSettings();

		expect(plugin.settings.useRandomImages).toBe(false);
		expect(plugin.settings).not.toHaveProperty("useUnsplashRandom");
		expect(saveData).toHaveBeenCalledTimes(1);
		const saved = saveData.mock.calls[0]?.[0] as Record<string, unknown>;
		expect(saved.useRandomImages).toBe(false);
		expect(saved).not.toHaveProperty("useUnsplashRandom");
	});

	it("新キーがすでにあるときは旧キーの値で上書きしない", async () => {
		const plugin = createPlugin();
		vi.spyOn(plugin, "loadData").mockResolvedValue({
			useUnsplashRandom: false,
			useRandomImages: true,
		});
		vi.spyOn(plugin, "saveData").mockResolvedValue();

		await plugin.loadSettings();

		expect(plugin.settings.useRandomImages).toBe(true);
		expect(plugin.settings).not.toHaveProperty("useUnsplashRandom");
	});

	it("旧キーが無いときは保存し直さない", async () => {
		const plugin = createPlugin();
		vi.spyOn(plugin, "loadData").mockResolvedValue({ useRandomImages: false });
		const saveData = vi.spyOn(plugin, "saveData").mockResolvedValue();

		await plugin.loadSettings();

		expect(plugin.settings.useRandomImages).toBe(false);
		expect(saveData).not.toHaveBeenCalled();
	});

	it("type・theme の無い項目に既定値を足して保存し、揃った項目は変えない", async () => {
		const plugin = createPlugin();
		vi.spyOn(plugin, "loadData").mockResolvedValue({
			images: [
				{ path: "a.png", enabled: true },
				{ type: "folder", path: "images", enabled: false, theme: "dark" },
			],
		});
		const saveData = vi.spyOn(plugin, "saveData").mockResolvedValue();

		await plugin.loadSettings();

		expect(plugin.settings.images).toEqual([
			{ type: "file", path: "a.png", enabled: true, theme: "both" },
			{ type: "folder", path: "images", enabled: false, theme: "dark" },
		]);
		expect(saveData).toHaveBeenCalledTimes(1);
	});

	it("画像リストに null が混ざっていても落ちず、null を除いて正規化して保存する", async () => {
		const plugin = createPlugin();
		vi.spyOn(plugin, "loadData").mockResolvedValue({
			images: [null, { path: "a.png", enabled: true }],
		});
		const saveData = vi.spyOn(plugin, "saveData").mockResolvedValue();

		await plugin.loadSettings();

		expect(plugin.settings.images).toEqual([
			{ type: "file", path: "a.png", enabled: true, theme: "both" },
		]);
		expect(saveData).toHaveBeenCalledTimes(1);
	});

	it("type はあって theme が無い項目には theme: \"both\" を足して保存する", async () => {
		const plugin = createPlugin();
		vi.spyOn(plugin, "loadData").mockResolvedValue({
			images: [
				{ type: "file", path: "a.png", enabled: true },
				{ type: "folder", path: "images", enabled: true, theme: "light" },
			],
		});
		const saveData = vi.spyOn(plugin, "saveData").mockResolvedValue();

		await plugin.loadSettings();

		expect(plugin.settings.images).toEqual([
			{ type: "file", path: "a.png", enabled: true, theme: "both" },
			{ type: "folder", path: "images", enabled: true, theme: "light" },
		]);
		expect(saveData).toHaveBeenCalledTimes(1);
	});

	it("theme が既知の値でない項目は \"both\" に直して保存し、既知の値は変えない", async () => {
		const plugin = createPlugin();
		vi.spyOn(plugin, "loadData").mockResolvedValue({
			images: [
				{ type: "file", path: "a.png", enabled: true, theme: "sepia" },
				{ type: "folder", path: "images", enabled: true, theme: "dark" },
			],
		});
		const saveData = vi.spyOn(plugin, "saveData").mockResolvedValue();

		await plugin.loadSettings();

		expect(plugin.settings.images).toEqual([
			{ type: "file", path: "a.png", enabled: true, theme: "both" },
			{ type: "folder", path: "images", enabled: true, theme: "dark" },
		]);
		expect(saveData).toHaveBeenCalledTimes(1);
	});

	it("すべての項目に type と theme があるときは保存し直さない", async () => {
		const plugin = createPlugin();
		vi.spyOn(plugin, "loadData").mockResolvedValue({
			images: [
				{ type: "file", path: "a.png", enabled: true, theme: "both" },
			],
		});
		const saveData = vi.spyOn(plugin, "saveData").mockResolvedValue();

		await plugin.loadSettings();

		expect(saveData).not.toHaveBeenCalled();
	});

	it("新形式の画像リストはそのまま使い、保存し直さない", async () => {
		const plugin = createPlugin();
		const images: ImageData[] = [
			{ type: "file", path: "a.png", enabled: false, theme: "both" },
			{ type: "folder", path: "images", enabled: true, theme: "dark" },
		];
		vi.spyOn(plugin, "loadData").mockResolvedValue({ images });
		const saveData = vi.spyOn(plugin, "saveData").mockResolvedValue();

		await plugin.loadSettings();

		expect(plugin.settings.images).toEqual(images);
		expect(saveData).not.toHaveBeenCalled();
	});

	it("保存データが無いとき、画像リストはデフォルト値と別の配列になる", async () => {
		const plugin = createPlugin();
		vi.spyOn(plugin, "loadData").mockResolvedValue(null);

		await plugin.loadSettings();
		
plugin.settings.images.push({
			type: "file",
			path: "a.png",
			enabled: true,
			theme: "both",
		});

		expect(plugin.settings.images).not.toBe(DEFAULT_SETTINGS.images);
		expect(DEFAULT_SETTINGS.images).toEqual([]);
	});

	it("設定の画像を追加しても、デフォルト値の画像リストは空のままになる", async () => {
		const plugin = createPlugin();
		vi.spyOn(plugin, "loadData").mockResolvedValue({});

		await plugin.loadSettings();
		
plugin.settings.images.push({
			type: "file",
			path: "a.png",
			enabled: true,
			theme: "both",
		});
		plugin.settings.images.splice(0, 1);

		expect(DEFAULT_SETTINGS.images).toEqual([]);
	});

	it("保存データの要素を書き換えても、読み込み元のデータは変わらない", async () => {
		const plugin = createPlugin();
		const saved = { images: [{ path: "a.png", enabled: true }] };
		vi.spyOn(plugin, "loadData").mockResolvedValue(saved);

		await plugin.loadSettings();
		const first = plugin.settings.images[0];
		if (!first) throw new Error("画像が読み込まれていません");
		first.enabled = false;
		first.path = "b.png";

		expect(saved.images).toEqual([{ path: "a.png", enabled: true }]);
	});

	it("保存データの画像リストに追加・削除しても、読み込み元の配列は変わらない", async () => {
		const plugin = createPlugin();
		const saved = { images: [{ path: "a.png", enabled: true }] };
		vi.spyOn(plugin, "loadData").mockResolvedValue(saved);

		await plugin.loadSettings();
		
plugin.settings.images.push({
			type: "file",
			path: "b.png",
			enabled: true,
			theme: "both",
		});
		plugin.settings.images.shift();

		expect(plugin.settings.images).not.toBe(saved.images);
		expect(saved.images).toEqual([{ path: "a.png", enabled: true }]);
	});

	it("別のインスタンスで読み込んだ設定は、画像リストを共有しない", async () => {
		const first = createPlugin();
		const second = createPlugin();
		vi.spyOn(first, "loadData").mockResolvedValue(null);
		vi.spyOn(second, "loadData").mockResolvedValue(null);

		await first.loadSettings();
		await second.loadSettings();
		
first.settings.images.push({
			type: "file",
			path: "a.png",
			enabled: true,
			theme: "both",
		});

		expect(second.settings.images).toEqual([]);
	});

	it("保存値のぼかし・明るさが範囲内なら、そのまま使う", async () => {
		const plugin = createPlugin();
		vi.spyOn(plugin, "loadData").mockResolvedValue({
			imageBlur: 20,
			imageBrightness: 0,
		});

		await plugin.loadSettings();

		expect(plugin.settings.imageBlur).toBe(20);
		expect(plugin.settings.imageBrightness).toBe(0);
	});

	it("保存値のぼかし・明るさが範囲外や非数値なら、既定値に戻す", async () => {
		const plugin = createPlugin();
		vi.spyOn(plugin, "loadData").mockResolvedValue({
			imageBlur: "10px",
			imageBrightness: 99,
		});

		await plugin.loadSettings();

		expect(plugin.settings.imageBlur).toBe(DEFAULT_SETTINGS.imageBlur);
		expect(plugin.settings.imageBrightness).toBe(
			DEFAULT_SETTINGS.imageBrightness,
		);
	});

	it("保存値のぼかし・明るさが負数や NaN なら、既定値に戻す", async () => {
		const plugin = createPlugin();
		vi.spyOn(plugin, "loadData").mockResolvedValue({
			imageBlur: -1,
			imageBrightness: Number.NaN,
		});

		await plugin.loadSettings();

		expect(plugin.settings.imageBlur).toBe(DEFAULT_SETTINGS.imageBlur);
		expect(plugin.settings.imageBrightness).toBe(
			DEFAULT_SETTINGS.imageBrightness,
		);
	});
});

describe("getImageUrls", () => {
	const loadWith = async (
		plugin: BackgroundSlideshowPlugin,
		data: Record<string, unknown>,
	) => {
		vi.spyOn(plugin, "loadData").mockResolvedValue(data);
		await plugin.loadSettings();
	};

	it("ランダム画像が有効なときは、画面サイズと画素密度に合わせた Lorem Picsum の URL を1件だけ返す", async () => {
		setScreen(1280, 720, 2);
		const plugin = createPlugin();
		await loadWith(plugin, { useRandomImages: true });

		const urls = plugin.getImageUrls();

		expect(urls).toHaveLength(1);
		expect(urls[0]).toMatch(/^https:\/\/picsum\.photos\/2560\/1440\?random=\d+$/);
	});

	it("縦長の画面では、高さが幅より大きい縦長の URL を要求する", async () => {
		setScreen(390, 844, 3);
		const plugin = createPlugin();
		await loadWith(plugin, { useRandomImages: true });

		expect(plugin.getImageUrls()[0]).toMatch(
			/^https:\/\/picsum\.photos\/1170\/2532\?random=\d+$/,
		);
	});

	it("画面が上限を超えるときは、縦横比を保ったまま両辺を縮めて 5000px に収める", async () => {
		setScreen(3000, 1500, 2);
		const plugin = createPlugin();
		await loadWith(plugin, { useRandomImages: true });

		expect(plugin.getImageUrls()[0]).toMatch(
			/^https:\/\/picsum\.photos\/5000\/2500\?random=\d+$/,
		);
	});

	it("画面の片方の辺が下限より小さいときは、縦横比を保ったまま両辺を拡大する", async () => {
		setScreen(150, 600, 2);
		const plugin = createPlugin();
		await loadWith(plugin, { useRandomImages: true });

		expect(plugin.getImageUrls()[0]).toMatch(
			/^https:\/\/picsum\.photos\/320\/1280\?random=\d+$/,
		);
	});

	it("縦横比が極端で上限と下限を両立できないときは、上限の 5000px を優先する", async () => {
		setScreen(100, 3000, 2);
		const plugin = createPlugin();
		await loadWith(plugin, { useRandomImages: true });

		expect(plugin.getImageUrls()[0]).toMatch(
			/^https:\/\/picsum\.photos\/167\/5000\?random=\d+$/,
		);
	});

	it("幅・高さ・画素密度が数値として取れないときは、従来どおり 1920×1080 を要求する", async () => {
		// window はあるが画面の値を持たない状態
		const plugin = createPlugin();
		await loadWith(plugin, { useRandomImages: true });

		expect(plugin.getImageUrls()[0]).toMatch(
			/^https:\/\/picsum\.photos\/1920\/1080\?random=\d+$/,
		);

		// 値は取れるが数値として成り立たないときもフォールバックする。
		// 他の値は正常に保ったまま1つずつ悪い値に差し替え、その値のガードを確かめる
		for (const key of [
			"innerWidth",
			"innerHeight",
			"devicePixelRatio",
		] as const) {
			setScreen(1280, 720, 2);
			vi.stubGlobal(key, Number.NaN);
			expect(plugin.getImageUrls()[0]).toMatch(
				/^https:\/\/picsum\.photos\/1920\/1080\?random=\d+$/,
			);
		}
	});

	it("window 自体が無いときも、1920×1080 にフォールバックする", async () => {
		vi.stubGlobal("window", undefined);
		const plugin = createPlugin();
		await loadWith(plugin, { useRandomImages: true });

		expect(plugin.getImageUrls()[0]).toMatch(
			/^https:\/\/picsum\.photos\/1920\/1080\?random=\d+$/,
		);
	});

	it("無効にした画像は含めない", async () => {
		const plugin = createPlugin();
		await loadWith(plugin, {
			useRandomImages: false,
			images: [
				{ path: "https://example.com/on.jpg", enabled: true },
				{ path: "https://example.com/off.jpg", enabled: false },
			],
		});

		expect(plugin.getImageUrls()).toEqual(["https://example.com/on.jpg"]);
	});

	it("http:// と https:// の URL はそのまま返す", async () => {
		const plugin = createPlugin();
		await loadWith(plugin, {
			useRandomImages: false,
			images: [
				{ path: "http://example.com/a.jpg", enabled: true },
				{ path: "https://example.com/b.jpg", enabled: true },
			],
		});

		expect(plugin.getImageUrls()).toEqual([
			"http://example.com/a.jpg",
			"https://example.com/b.jpg",
		]);
	});

	it("Vault 内のファイルはリソースパスに変換する", async () => {
		const plugin = createPlugin({ files: [makeFile("images/a.png")] });
		await loadWith(plugin, {
			useRandomImages: false,
			images: [{ path: "images/a.png", enabled: true }],
		});

		expect(plugin.getImageUrls()).toEqual(["app://local/images/a.png"]);
	});

	it("Vault に無いファイルは含めず、警告を出して飛ばす（file:// にはしない）", async () => {
		const plugin = createPlugin();
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		await loadWith(plugin, {
			useRandomImages: false,
			images: [{ path: "/outside/missing.png", enabled: true }],
		});

		expect(plugin.getImageUrls()).toEqual([]);
		expect(warn).toHaveBeenCalledTimes(1);
		expect(warn).toHaveBeenCalledWith(
			expect.stringContaining("not found"),
			"/outside/missing.png",
		);
		warn.mockRestore();
	});

	it("1件の読み込みで例外が出ても、その画像だけ除いて警告し、他は返す", async () => {
		const plugin = createPlugin({ throwOn: ["broken.png"] });
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		await loadWith(plugin, {
			useRandomImages: false,
			images: [
				{ path: "broken.png", enabled: true },
				{ path: "https://example.com/ok.jpg", enabled: true },
			],
		});

		expect(plugin.getImageUrls()).toEqual(["https://example.com/ok.jpg"]);
		expect(warn).toHaveBeenCalledTimes(1);
		warn.mockRestore();
	});

	it("フォルダを指定すると、フォルダとサブフォルダの画像をパス順に追加する", async () => {
		const folder = makeFolder("images", [
			makeFile("images/b.png"),
			makeFolder("images/sub", [
				makeFile("images/sub/c.png"),
				makeFile("images/sub/note.md"),
			]),
			makeFile("images/a.jpg"),
		]);
		const plugin = createPlugin({ folders: [folder] });
		await loadWith(plugin, {
			useRandomImages: false,
			images: [{ type: "folder", path: "images", enabled: true }],
		});

		expect(plugin.getImageUrls()).toEqual([
			"app://local/images/a.jpg",
			"app://local/images/b.png",
			"app://local/images/sub/c.png",
		]);
	});

	it("無効にしたフォルダは対象にしない", async () => {
		const folder = makeFolder("images", [makeFile("images/a.png")]);
		const plugin = createPlugin({ folders: [folder] });
		await loadWith(plugin, {
			useRandomImages: false,
			images: [{ type: "folder", path: "images", enabled: false }],
		});

		expect(plugin.getImageUrls()).toEqual([]);
	});

	it("ファイル指定とフォルダ内の画像が重なるときは1回だけ入れる", async () => {
		const folder = makeFolder("images", [
			makeFile("images/a.png"),
			makeFile("images/b.png"),
		]);
		const plugin = createPlugin({
			folders: [folder],
			files: [makeFile("images/a.png"), makeFile("images/b.png")],
		});
		await loadWith(plugin, {
			useRandomImages: false,
			images: [
				{ type: "file", path: "images/a.png", enabled: true },
				{ type: "folder", path: "images", enabled: true },
			],
		});

		expect(plugin.getImageUrls()).toEqual([
			"app://local/images/a.png",
			"app://local/images/b.png",
		]);
	});

	it("重なり合う2つのフォルダを指定しても、画像は1回だけ入る", async () => {
		const folder = makeFolder("images", [
			makeFile("images/a.png"),
			makeFolder("images/sub", [makeFile("images/sub/c.png")]),
		]);
		const sub = makeFolder("images/sub", [makeFile("images/sub/c.png")]);
		const plugin = createPlugin({ folders: [folder, sub] });
		await loadWith(plugin, {
			useRandomImages: false,
			images: [
				{ type: "folder", path: "images", enabled: true },
				{ type: "folder", path: "images/sub", enabled: true },
			],
		});

		expect(plugin.getImageUrls()).toEqual([
			"app://local/images/a.png",
			"app://local/images/sub/c.png",
		]);
	});

	it("見つからないフォルダは警告して飛ばし、他の項目は返す", async () => {
		const plugin = createPlugin();
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		await loadWith(plugin, {
			useRandomImages: false,
			images: [
				{ type: "folder", path: "missing", enabled: true },
				{ type: "file", path: "https://example.com/ok.jpg", enabled: true },
			],
		});

		expect(plugin.getImageUrls()).toEqual(["https://example.com/ok.jpg"]);
		expect(warn).toHaveBeenCalledTimes(1);
		expect(warn).toHaveBeenCalledWith(
			expect.stringContaining("Folder not found"),
			"missing",
		);
		warn.mockRestore();
	});

	it("ルートフォルダは対象外なので警告して飛ばす", async () => {
		const root = makeFolder("/", [makeFile("a.png")]);
		const plugin = createPlugin({ folders: [root] });
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		await loadWith(plugin, {
			useRandomImages: false,
			images: [{ type: "folder", path: "/", enabled: true }],
		});

		expect(plugin.getImageUrls()).toEqual([]);
		expect(warn).toHaveBeenCalledTimes(1);
		warn.mockRestore();
	});

	it("フォルダの読み込みで例外が出ても、そのフォルダだけ除いて警告し、他は返す", async () => {
		const plugin = createPlugin({ throwOnFolder: ["broken"] });
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		await loadWith(plugin, {
			useRandomImages: false,
			images: [
				{ type: "folder", path: "broken", enabled: true },
				{ type: "file", path: "https://example.com/ok.jpg", enabled: true },
			],
		});

		expect(plugin.getImageUrls()).toEqual(["https://example.com/ok.jpg"]);
		expect(warn).toHaveBeenCalledTimes(1);
		expect(warn).toHaveBeenCalledWith(
			expect.stringContaining("Failed to read folder"),
			"broken",
			expect.any(Error),
		);
		warn.mockRestore();
	});

	const themeImages = [
		{
			path: "https://example.com/both.jpg",
			enabled: true,
			theme: "both",
		},
		{
			path: "https://example.com/light.jpg",
			enabled: true,
			theme: "light",
		},
		{
			path: "https://example.com/dark.jpg",
			enabled: true,
			theme: "dark",
		},
	];

	it("ライトテーマでは Light theme と Both themes の項目だけを返す", async () => {
		const plugin = createPlugin({ darkMode: false });
		await loadWith(plugin, {
			useRandomImages: false,
			images: themeImages,
		});

		expect(plugin.getImageUrls()).toEqual([
			"https://example.com/both.jpg",
			"https://example.com/light.jpg",
		]);
	});

	it("ダークテーマでは Dark theme と Both themes の項目だけを返す", async () => {
		const plugin = createPlugin({ darkMode: true });
		await loadWith(plugin, {
			useRandomImages: false,
			images: themeImages,
		});

		expect(plugin.getImageUrls()).toEqual([
			"https://example.com/both.jpg",
			"https://example.com/dark.jpg",
		]);
	});

	it("フォルダの項目もテーマで絞り込む", async () => {
		const plugin = createPlugin({
			darkMode: true,
			folders: [
				makeFolder("light", [makeFile("light/a.png")]),
				makeFolder("dark", [makeFile("dark/b.png")]),
				makeFolder("both", [makeFile("both/c.png")]),
			],
		});
		await loadWith(plugin, {
			useRandomImages: false,
			images: [
				{ type: "folder", path: "light", enabled: true, theme: "light" },
				{ type: "folder", path: "dark", enabled: true, theme: "dark" },
				{ type: "folder", path: "both", enabled: true, theme: "both" },
			],
		});

		expect(plugin.getImageUrls()).toEqual([
			"app://local/dark/b.png",
			"app://local/both/c.png",
		]);
	});

	it("テーマが合わないフォルダは存在確認の前に除外する", async () => {
		const plugin = createPlugin({ darkMode: true });
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		await loadWith(plugin, {
			useRandomImages: false,
			images: [
				{ type: "folder", path: "missing", enabled: true, theme: "light" },
			],
		});

		expect(plugin.getImageUrls()).toEqual([]);
		expect(warn).not.toHaveBeenCalled();
		warn.mockRestore();
	});

	it("保存データの theme が未知の値でも \"both\" に正規化され、どちらのテーマでも返す", async () => {
		const plugin = createPlugin({ darkMode: true });
		await loadWith(plugin, {
			useRandomImages: false,
			images: [
				{
					path: "https://example.com/edited.jpg",
					enabled: true,
					theme: "sepia",
				},
			],
		});

		expect(plugin.getImageUrls()).toEqual([
			"https://example.com/edited.jpg",
		]);
	});
});

// startSlideshow() / nextSlide() が使う分だけを持つ、DOM の簡易版
class FakeElement {
	className = "";
	src = "";
	style: Record<string, string> = {};
	children: FakeElement[] = [];
	removed = false;
	parent: FakeElement | null = null;
	constructor(public tagName: string) {}
	appendChild(child: FakeElement) {
		child.parent = this;
		this.children.push(child);
		return child;
	}
	prepend(child: FakeElement) {
		// すでに子にある要素は実際の DOM と同じく先頭へ移す
		const index = this.children.indexOf(child);
		if (index >= 0) this.children.splice(index, 1);
		child.parent = this;
		this.children.unshift(child);
	}
	// Obsidian の createEl / createDiv と同じく、作った要素を親の末尾に追加する
	createEl(tag: string, opts?: { cls?: string }): FakeElement {
		return this.appendChild(newFakeElement(tag, opts));
	}
	createDiv(opts?: { cls?: string }): FakeElement {
		return this.appendChild(newFakeElement("div", opts));
	}
	remove() {
		this.removed = true;
		// 実際の DOM と同じく親からも外す
		const parent = this.parent;
		if (parent) {
			const index = parent.children.indexOf(this);
			if (index >= 0) parent.children.splice(index, 1);
		}
		this.parent = null;
	}
	hasClass(cls: string): boolean {
		return this.className.split(" ").includes(cls);
	}
	addClass(cls: string) {
		if (!this.hasClass(cls)) {
			this.className = [this.className, cls].filter(Boolean).join(" ");
		}
	}
	removeClass(cls: string) {
		this.className = this.className
			.split(" ")
			.filter((c) => c && c !== cls)
			.join(" ");
	}
	toggleClass(cls: string, value: boolean) {
		if (value) this.addClass(cls);
		else this.removeClass(cls);
	}
	setCssProps(props: Record<string, string>) {
		Object.assign(this.style, props);
	}
	setCssStyles(styles: Record<string, string>) {
		Object.assign(this.style, styles);
	}
	querySelector(tag: string): FakeElement | null {
		return this.children.find((c) => c.tagName === tag) ?? null;
	}
}

// Obsidian のグローバル createEl / createDiv と同じく、親に付けずに要素を作る
function newFakeElement(tag: string, opts?: { cls?: string }): FakeElement {
	const el = new FakeElement(tag);
	if (opts?.cls) el.className = opts.cls;
	return el;
}

// 各ウィンドウの document の簡易版。body と可視性の状態、
// main.ts が張るイベントリスナーの記録だけを持つ
class FakeDocument {
	hidden = false;
	focused = true;
	readonly listeners: { type: string; cb: () => void }[] = [];
	readonly winListeners: { type: string; cb: () => void }[] = [];

	constructor(public body: FakeElement) {}

	readonly defaultView = {
		addEventListener: (type: string, cb: () => void) => {
			this.winListeners.push({ type, cb });
		},
		removeEventListener: (type: string, cb: () => void) => {
			const index = this.winListeners.findIndex(
				(l) => l.type === type && l.cb === cb,
			);
			if (index >= 0) this.winListeners.splice(index, 1);
		},
		// テストが差し替えたグローバルの getComputedStyle に委譲する
		getComputedStyle: (el: Element) =>
			typeof getComputedStyle === "function"
				? getComputedStyle(el)
				: ({ backgroundColor: "" } as CSSStyleDeclaration),
	};

	addEventListener(type: string, cb: () => void) {
		this.listeners.push({ type, cb });
	}
	removeEventListener(type: string, cb: () => void) {
		const index = this.listeners.findIndex(
			(l) => l.type === type && l.cb === cb,
		);
		if (index >= 0) this.listeners.splice(index, 1);
	}
	hasFocus(): boolean {
		return this.focused;
	}
	// テストからイベントを発生させる
	fire(type: string) {
		for (const l of [...this.listeners]) if (l.type === type) l.cb();
	}
	fireWindow(type: string) {
		for (const l of [...this.winListeners]) if (l.type === type) l.cb();
	}
}

// 起きているウィンドウの document。stubDom がメインウィンドウ分を作り、
// テストで push するとポップアウトウィンドウを足せる。
// createPlugin の workspace.iterateAllLeaves がこの一覧を leaf として返す
let stubbedDocs: FakeDocument[] = [];

// メインウィンドウ相当の document を body 付きで作る。
// Obsidian のグローバル createDiv も差し替える
function stubDom(body: FakeElement): FakeDocument {
	const doc = new FakeDocument(body);
	stubbedDocs = [doc];
	vi.stubGlobal("createDiv", (opts?: { cls?: string }) =>
		newFakeElement("div", opts),
	);
	return doc;
}

// 画面の大きさと画素密度を差し替える。テストでは window が globalThis を
// 指すため、同名のグローバルとして stub すると window.innerWidth などに見える
const setScreen = (width: number, height: number, ratio: number) => {
	vi.stubGlobal("innerWidth", width);
	vi.stubGlobal("innerHeight", height);
	vi.stubGlobal("devicePixelRatio", ratio);
};

// window はテスト環境に存在しないため、タイマーや画面サイズの参照用に
// 全テストへ最小限のものを用意する。DOM を使う describe では
// stubDom がメインウィンドウの document を body 付きで作る
beforeEach(() => {
	stubbedDocs = [];
	vi.stubGlobal("window", globalThis);
});

afterEach(() => {
	vi.unstubAllGlobals();
});

interface Deferred {
	url: string;
	resolve: (ok: boolean) => void;
}

describe("スライドの切り替え", () => {
	const DURATION_SECONDS = 10;
	let body: FakeElement & {
		classList: { add: () => void; remove: () => void };
	};
	let loads: Deferred[];
	let bodyVars: Map<string, string>;

	beforeEach(() => {
		vi.useFakeTimers();
		bodyVars = new Map();
		body = Object.assign(new FakeElement("body"), {
			classList: { add: () => {}, remove: () => {} },
			// createDiv は FakeElement 既定（子に追加する）を使う。
			// コンテナの挿入と透過色の一時要素の両方がこれを通る
		});
		body.style = Object.assign(body.style, {
			setProperty: (n: string, v: string) => {
				bodyVars.set(n, v);
			},
			removeProperty: (n: string) => {
				bodyVars.delete(n);
			},
		});
		stubDom(body);
		vi.stubGlobal("window", globalThis);
		vi.stubGlobal("getComputedStyle", () => ({
			backgroundColor: "rgb(1, 2, 3)",
		}));

		// 読み込みは呼ばれた順に記録し、テスト側で resolve するまで終わらない
		loads = [];
		vi.mocked(loadImage).mockReset();
		vi.mocked(loadImage).mockImplementation(
			(img, url) =>
				new Promise<boolean>((resolve) => {
					(img as unknown as FakeElement).src = url;
					loads.push({ url, resolve });
				}),
		);
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	const start = async (data: Record<string, unknown>) => {
		const plugin = createPlugin();
		vi.spyOn(plugin, "loadData").mockResolvedValue({
			duration: DURATION_SECONDS,
			...data,
		});
		await plugin.loadSettings();
		plugin.startSlideshow();
		const container = body.children[0]!;
		return { plugin, container };
	};

	const visible = (container: FakeElement) =>
		container.children.map((layer) => layer.hasClass(LAYER_VISIBLE_CLASS));
	const srcs = (container: FakeElement) =>
		container.children.map((layer) => layer.querySelector("img")!.src);

	const tick = async () => {
		vi.advanceTimersByTime(DURATION_SECONDS * 1000);
		await Promise.resolve();
	};
	const settle = async (index: number, ok: boolean) => {
		loads[index]!.resolve(ok);
		// Promise.all の先にある切り替え処理まで、await の続きを実行させる
		for (let i = 0; i < 10; i++) await Promise.resolve();
	};

	const urlImages = [
		{ path: "https://example.com/a.jpg", enabled: true },
		{ path: "https://example.com/b.jpg", enabled: true },
		{ path: "https://example.com/c.jpg", enabled: true },
	];

	it("登録画像が何枚あってもレイヤーは2枚だけ作り、起動時は1枚目だけ読み込む", async () => {
		const { container } = await start({
			useRandomImages: false,
			images: urlImages,
		});

		expect(container.children).toHaveLength(2);
		expect(srcs(container)).toEqual(["https://example.com/a.jpg", ""]);
		expect(visible(container)).toEqual([true, false]);
	});

	it("コンテナ・レイヤー・画像を所定の class と親子関係で body の先頭に作る", async () => {
		const { container } = await start({
			useRandomImages: false,
			images: urlImages,
		});

		expect(container.tagName).toBe("div");
		expect(container.className).toBe("background-slideshow-container");
		expect(
			container.children.map((l) => l.hasClass("background-slideshow-layer")),
		).toEqual([true, true]);
		for (const layer of container.children) {
			expect(layer.children).toHaveLength(1);
			expect(layer.children[0]!.tagName).toBe("img");
			expect(layer.children[0]!.className).toBe("background-slideshow-image");
		}
	});

	it("次の画像の読み込みが終わるまではフェードを始めず、終わってから切り替える", async () => {
		const { container } = await start({
			useRandomImages: false,
			images: urlImages,
		});

		await tick();
		expect(loads.map((l) => l.url)).toEqual(["https://example.com/b.jpg"]);
		expect(visible(container)).toEqual([true, false]);

		await settle(0, true);
		expect(visible(container)).toEqual([false, true]);
	});

	it("レイヤーを入れ替えながら、登録順に画像を切り替えて先頭に戻る", async () => {
		const { container } = await start({
			useRandomImages: false,
			images: urlImages,
		});

		for (let i = 0; i < 3; i++) {
			await tick();
			await settle(i, true);
		}

		expect(loads.map((l) => l.url)).toEqual([
			"https://example.com/b.jpg",
			"https://example.com/c.jpg",
			"https://example.com/a.jpg",
		]);
		expect(visible(container)).toEqual([false, true]);
		expect(srcs(container)[1]).toBe("https://example.com/a.jpg");
	});

	it("ランダム画像では、切り替えのたびに新しい URL を1件作って読み込む", async () => {
		setScreen(1280, 720, 1);
		await start({ useRandomImages: true });

		await tick();
		await settle(0, true);
		await tick();

		expect(loads).toHaveLength(2);
		for (const { url } of loads) {
			expect(url).toMatch(/^https:\/\/picsum\.photos\/1280\/720\?random=\d+$/);
		}
	});

	it("ランダム画像では、画面の大きさを変えたあとの切り替えから新しいサイズで要求する", async () => {
		setScreen(1280, 720, 1);
		const { container } = await start({ useRandomImages: true });
		const before = srcs(container)[0];

		// 画面を縮めても、表示中の画像はそのまま差し替えない
		setScreen(800, 600, 2);
		expect(srcs(container)[0]).toBe(before);

		// 次の切り替えからは新しい画面サイズで要求する
		await tick();
		expect(loads).toHaveLength(1);
		expect(loads[0]!.url).toMatch(
			/^https:\/\/picsum\.photos\/1600\/1200\?random=\d+$/,
		);
	});

	it("読み込みに失敗したら切り替えを見送り、今の画像を表示し続ける", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const { container } = await start({
			useRandomImages: false,
			images: urlImages,
		});

		await tick();
		await settle(0, false);

		expect(visible(container)).toEqual([true, false]);
		expect(warn).toHaveBeenCalledTimes(1);

		// 次の回は同じ画像から改めて試す
		await tick();
		expect(loads[1]!.url).toBe("https://example.com/b.jpg");
		warn.mockRestore();
	});

	it("読み込み中に次の切り替え時刻が来ても、その回は何もしない", async () => {
		await start({ useRandomImages: false, images: urlImages });

		await tick();
		await tick();

		expect(loads).toHaveLength(1);
	});

	it("停止後に読み込みが終わっても、画面を触らない", async () => {
		const { plugin, container } = await start({
			useRandomImages: false,
			images: urlImages,
		});

		await tick();
		plugin.stopSlideshow();
		await settle(0, true);

		expect(visible(container)).toEqual([true, false]);
	});

	it("再起動後に古い読み込みが終わっても、新しいスライドショーに影響しない", async () => {
		const { plugin, container: oldContainer } = await start({
			useRandomImages: false,
			images: urlImages,
		});

		await tick();
		plugin.startSlideshow();
		const newContainer = body.children[0]!;
		await settle(0, true);

		expect(visible(oldContainer)).toEqual([true, false]);
		expect(visible(newContainer)).toEqual([true, false]);

		// 新しいスライドショーは古い読み込みに妨げられず切り替えられる
		await tick();
		expect(loads).toHaveLength(2);
		await settle(1, true);
		expect(visible(newContainer)).toEqual([false, true]);
	});

	it("画像が1枚だけなら切り替えない", async () => {
		await start({
			useRandomImages: false,
			images: [{ path: "https://example.com/a.jpg", enabled: true }],
		});

		await tick();

		expect(loads).toHaveLength(0);
	});

	it("停止しても、画面の部品を片付けるだけで URL の解放は行わない", async () => {
		const revoke = vi.spyOn(URL, "revokeObjectURL");
		const { plugin } = await start({
			useRandomImages: false,
			images: urlImages,
		});

		const container = body.children[0]!;

		plugin.stopSlideshow();

		expect(container.removed).toBe(true);
		expect(revoke).not.toHaveBeenCalled();
		revoke.mockRestore();
	});

	it("停止と再起動を繰り返しても、古い背景は取り除かれ最新の1組だけが残り、URL の解放は行わない", async () => {
		const revoke = vi.spyOn(URL, "revokeObjectURL");
		const { plugin } = await start({
			useRandomImages: false,
			images: urlImages,
		});

		const first = body.children[0]!;

		plugin.startSlideshow();
		const second = body.children[0]!;
		plugin.stopSlideshow();
		plugin.startSlideshow();
		const third = body.children[0]!;

		expect([first.removed, second.removed, third.removed]).toEqual([
			true,
			true,
			false,
		]);
		expect(third.children).toHaveLength(2);
		expect(revoke).not.toHaveBeenCalled();
		revoke.mockRestore();
	});

	it("開始すると画像効果の CSS 変数を設定し、停止すると消す", async () => {
		const { plugin } = await start({
			useRandomImages: false,
			images: urlImages,
			imageBlur: 10,
			imageBrightness: 0.5,
		});

		expect(bodyVars.get("--background-slideshow-blur")).toBe("10px");
		expect(bodyVars.get("--background-slideshow-brightness")).toBe("0.5");

		plugin.stopSlideshow();

		expect(bodyVars.has("--background-slideshow-blur")).toBe(false);
		expect(bodyVars.has("--background-slideshow-brightness")).toBe(false);
	});

	it("画像が0枚ならコンテナを作らず、画像効果の CSS 変数も設定しない", async () => {
		await start({ useRandomImages: false, images: [] });

		expect(body.children).toHaveLength(0);
		expect(bodyVars.has("--background-slideshow-blur")).toBe(false);
	});
});

describe("画像効果 (slow zoom)", () => {
	const DURATION_SECONDS = 10;
	const FADE_SECONDS = 5;
	let body: FakeElement;
	let loads: Deferred[];

	beforeEach(() => {
		vi.useFakeTimers();
		body = Object.assign(new FakeElement("body"), {
			classList: { add: () => {}, remove: () => {} },
			// createDiv は FakeElement 既定（子に追加する）を使う。
			// コンテナの挿入と透過色の一時要素の両方がこれを通る
		});
		body.style = Object.assign(body.style, {
			setProperty: () => {},
			removeProperty: () => {},
		});
		stubDom(body);
		vi.stubGlobal("window", globalThis);
		vi.stubGlobal("getComputedStyle", () => ({
			backgroundColor: "rgb(1, 2, 3)",
		}));

		loads = [];
		vi.mocked(loadImage).mockReset();
		vi.mocked(loadImage).mockImplementation(
			(img, url) =>
				new Promise<boolean>((resolve) => {
					(img as unknown as FakeElement).src = url;
					loads.push({ url, resolve });
				}),
		);
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	const start = async (data: Record<string, unknown>) => {
		const plugin = createPlugin();
		vi.spyOn(plugin, "loadData").mockResolvedValue({
			duration: DURATION_SECONDS,
			fadeTime: FADE_SECONDS,
			useRandomImages: false,
			images: [
				{ path: "https://example.com/a.jpg", enabled: true },
				{ path: "https://example.com/b.jpg", enabled: true },
			],
			...data,
		});
		await plugin.loadSettings();
		plugin.startSlideshow();
		return { plugin, container: body.children[0]! };
	};

	const imgOf = (container: FakeElement, layerIndex: number) =>
		container.children[layerIndex]!.querySelector("img")!;

	const tick = async () => {
		vi.advanceTimersByTime(DURATION_SECONDS * 1000);
		await Promise.resolve();
	};
	const settle = async (index: number, ok: boolean) => {
		loads[index]!.resolve(ok);
		// Promise.all の先にある切り替え処理まで、await の続きを実行させる
		for (let i = 0; i < 10; i++) await Promise.resolve();
	};

	it("既定の効果 \"none\" ではクラスも時間変数も付かない", async () => {
		const { container } = await start({});

		expect(imgOf(container, 0).hasClass(IMAGE_ZOOM_CLASS)).toBe(false);
		expect(
			container.style["--background-slideshow-zoom-duration"],
		).toBeUndefined();
	});

	it("slow-zoom: 最初の画像に is-zooming が付き、コンテナに duration+fadeTime の時間が書かれる", async () => {
		const { container } = await start({ imageEffect: "slow-zoom" });

		expect(imgOf(container, 0).hasClass(IMAGE_ZOOM_CLASS)).toBe(true);
		expect(
			container.style["--background-slideshow-zoom-duration"],
		).toBe(`${DURATION_SECONDS + FADE_SECONDS}s`);
	});

	it("切り替えで新しい画像の img にクラスを付け直し、古い画像にはクラスが残る（フェード中に縮まない）", async () => {
		const { container } = await start({ imageEffect: "slow-zoom" });

		await tick();
		await settle(0, true);

		expect(imgOf(container, 1).hasClass(IMAGE_ZOOM_CLASS)).toBe(true);
		expect(imgOf(container, 0).hasClass(IMAGE_ZOOM_CLASS)).toBe(true);
	});

	it("効果が無効なら切り替え時にも is-zooming は付かない", async () => {
		const { container } = await start({ imageEffect: "none" });

		await tick();
		await settle(0, true);

		expect(imgOf(container, 1).hasClass(IMAGE_ZOOM_CLASS)).toBe(false);
	});

	it("画像が1枚だけでも、周期ごとに拡大アニメーションをやり直す", async () => {
		const { container } = await start({
			imageEffect: "slow-zoom",
			images: [{ path: "https://example.com/a.jpg", enabled: true }],
		});
		const img = imgOf(container, 0);
		const remove = vi.spyOn(img, "removeClass");
		const add = vi.spyOn(img, "addClass");

		await tick();

		// 切り替えは起きず画像の読み込みも無いが、クラスは付け直される
		expect(loads).toHaveLength(0);
		expect(remove).toHaveBeenCalledWith(IMAGE_ZOOM_CLASS);
		expect(add).toHaveBeenCalledWith(IMAGE_ZOOM_CLASS);
		expect(img.hasClass(IMAGE_ZOOM_CLASS)).toBe(true);
	});

	it("一時停止中はコンテナに is-paused が付き、再開で外れる", async () => {
		const { plugin, container } = await start({
			imageEffect: "slow-zoom",
		});

		plugin.togglePause();
		expect(container.hasClass(CONTAINER_PAUSED_CLASS)).toBe(true);

		plugin.togglePause();
		expect(container.hasClass(CONTAINER_PAUSED_CLASS)).toBe(false);
	});
});

describe("css-change によるテーマ追従", () => {
	const DURATION_SECONDS = 10;
	let classes: Set<string>;
	let body: FakeElement & {
		classList: {
			add: (cls: string) => void;
			remove: (cls: string) => void;
			contains: (cls: string) => boolean;
		};
	};

	beforeEach(() => {
		vi.useFakeTimers();
		classes = new Set();
		body = Object.assign(new FakeElement("body"), {
			classList: {
				add: (cls: string) => classes.add(cls),
				remove: (cls: string) => classes.delete(cls),
				contains: (cls: string) => classes.has(cls),
			},
			// createDiv は FakeElement 既定（子に追加する）を使う。
			// コンテナの挿入と透過色の一時要素の両方がこれを通る
		});
		body.style = Object.assign(body.style, {
			setProperty: () => {},
			removeProperty: () => {},
		});
		stubDom(body);
		vi.stubGlobal("window", globalThis);
		vi.stubGlobal("getComputedStyle", () => ({
			backgroundColor: "rgb(1, 2, 3)",
		}));
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	// onload() を実行し、登録された css-change のハンドラを取り出す
	const loadPlugin = async (
		options: FakeVaultOptions = {},
		data: Record<string, unknown> = {},
	) => {
		const plugin = createPlugin(options);
		vi.spyOn(plugin, "loadData").mockResolvedValue({
			useRandomImages: false,
			images: [{ path: "https://example.com/a.jpg", enabled: true }],
			duration: DURATION_SECONDS,
			...data,
		});
		const registerEvent = vi.spyOn(plugin, "registerEvent");
		await plugin.onload();
		const { workspace } = plugin.app as unknown as {
			workspace: { on: Mock };
		};
		const on = workspace.on;
		const call = on.mock.calls.find(([name]) => name === "css-change");
		const handler = call?.[1] as () => void;
		return { plugin, registerEvent, handler, on };
	};

	// テストから現在のテーマを切り替える
	const setDarkMode = (
		plugin: BackgroundSlideshowPlugin,
		darkMode: boolean,
	) => {
		(plugin.app as unknown as { darkMode: boolean }).darkMode = darkMode;
	};

	it("css-change を登録し、戻り値を registerEvent に渡す", async () => {
		const { on, registerEvent } = await loadPlugin();

		expect(on).toHaveBeenCalledWith("css-change", expect.any(Function));
		expect(registerEvent).toHaveBeenCalledWith(on.mock.results[0]?.value);
	});

	it("透過を適用している間は、css-change で透過色を作り直す", async () => {
		const { plugin, handler } = await loadPlugin();
		plugin.startSlideshow();
		expect(classes.has("background-slideshow-active")).toBe(true);
		const apply = vi.spyOn(plugin, "applyTransparency");

		handler();

		expect(apply).toHaveBeenCalledTimes(1);
	});

	it("透過を適用していないときは、css-change で何もしない", async () => {
		const { plugin, handler } = await loadPlugin();
		const apply = vi.spyOn(plugin, "applyTransparency");

		handler();

		expect(classes.has("background-slideshow-active")).toBe(false);
		expect(apply).not.toHaveBeenCalled();
	});

	it("停止後の css-change では透過を再適用しない", async () => {
		const { plugin, handler } = await loadPlugin();
		plugin.startSlideshow();
		plugin.stopSlideshow();
		const apply = vi.spyOn(plugin, "applyTransparency");

		handler();

		expect(apply).not.toHaveBeenCalled();
	});

	it("css-change で、変わった背景色を透過色に反映する", async () => {
		const { plugin, handler } = await loadPlugin();
		plugin.startSlideshow();
		const vars = new Map<string, string>();
		(
			body.style as unknown as {
				setProperty: (name: string, value: string) => void;
			}
		).setProperty = (name, value) => {
			vars.set(name, value);
		};
		const opacity = plugin.settings.paneOpacity;
		vi.stubGlobal("getComputedStyle", () => ({
			backgroundColor: "rgb(200, 100, 50)",
		}));

		handler();

		expect(vars.get("--background-transparent")).toBe(
			`rgba(200, 100, 50, ${opacity})`,
		);
	});

	it("テーマが明から暗に切り替わると、手動モードのスライドショーを作り直す", async () => {
		const { plugin, handler } = await loadPlugin();
		const start = vi
			.spyOn(plugin, "startSlideshow")
			.mockImplementation(() => {});

		setDarkMode(plugin, true);
		handler();

		expect(start).toHaveBeenCalledTimes(1);
	});

	it("テーマが暗から明に切り替わっても作り直し、さらに切り替わればもう一度作り直す", async () => {
		const { plugin, handler } = await loadPlugin({ darkMode: true });
		const start = vi
			.spyOn(plugin, "startSlideshow")
			.mockImplementation(() => {});

		setDarkMode(plugin, false);
		handler();
		expect(start).toHaveBeenCalledTimes(1);

		setDarkMode(plugin, true);
		handler();
		expect(start).toHaveBeenCalledTimes(2);
	});

	it("css-change だけでテーマが変わっていないときは、作り直さない", async () => {
		const { plugin, handler } = await loadPlugin();
		const start = vi
			.spyOn(plugin, "startSlideshow")
			.mockImplementation(() => {});

		handler();

		expect(start).not.toHaveBeenCalled();
	});

	it("スライドショーが無効なら、テーマが切り替わっても始めない", async () => {
		const { plugin, handler } = await loadPlugin({}, { enabled: false });
		const start = vi
			.spyOn(plugin, "startSlideshow")
			.mockImplementation(() => {});

		setDarkMode(plugin, true);
		handler();

		expect(start).not.toHaveBeenCalled();
	});

	it("ランダム画像モードでは、テーマが切り替わっても作り直さない", async () => {
		const { plugin, handler } = await loadPlugin(
			{},
			{ useRandomImages: true },
		);
		const start = vi
			.spyOn(plugin, "startSlideshow")
			.mockImplementation(() => {});

		setDarkMode(plugin, true);
		handler();

		expect(start).not.toHaveBeenCalled();
	});
});

describe("透過用 CSS 変数の後片付け", () => {
	const DURATION_SECONDS = 10;
	const TRANSPARENCY_VARS = [
		"--background-transparent",
		"--background-partially-transparent",
		"--background-tabs-transparent",
	];
	let vars: Map<string, string>;
	let classes: Set<string>;
	let body: FakeElement;

	beforeEach(() => {
		vi.useFakeTimers();
		vars = new Map();
		classes = new Set();
		body = Object.assign(new FakeElement("body"), {
			classList: {
				add: (cls: string) => classes.add(cls),
				remove: (cls: string) => classes.delete(cls),
				contains: (cls: string) => classes.has(cls),
			},
			// createDiv は FakeElement 既定（子に追加する）を使う。
			// コンテナの挿入と透過色の一時要素の両方がこれを通る
		});
		body.style = Object.assign(body.style, {
			setProperty: (name: string, value: string) => vars.set(name, value),
			removeProperty: (name: string) => vars.delete(name),
		});
		stubDom(body);
		vi.stubGlobal("window", globalThis);
		vi.stubGlobal("getComputedStyle", () => ({
			backgroundColor: "rgb(1, 2, 3)",
		}));
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	const loadPlugin = async () => {
		const plugin = createPlugin();
		vi.spyOn(plugin, "loadData").mockResolvedValue({
			useRandomImages: false,
			images: [{ path: "https://example.com/a.jpg", enabled: true }],
			duration: DURATION_SECONDS,
		});
		await plugin.loadSettings();
		return plugin;
	};

	it("スライドショーを開始すると3つの変数とクラスが設定される", async () => {
		const plugin = await loadPlugin();

		plugin.startSlideshow();

		for (const name of TRANSPARENCY_VARS) {
			expect(vars.has(name)).toBe(true);
		}
		expect(classes.has("background-slideshow-active")).toBe(true);
	});

	it("スライドショーを停止すると、3つの変数とクラスが body から消える", async () => {
		const plugin = await loadPlugin();
		plugin.startSlideshow();

		plugin.stopSlideshow();

		expect([...vars.keys()]).toEqual([]);
		expect(classes.has("background-slideshow-active")).toBe(false);
	});

	it("プラグインを無効化（onunload）したときも、3つの変数が残らない", async () => {
		const plugin = await loadPlugin();
		plugin.startSlideshow();

		plugin.onunload();

		for (const name of TRANSPARENCY_VARS) {
			expect(vars.has(name)).toBe(false);
		}
	});

	it("停止しても、透過用以外の body の変数は消さない", async () => {
		const plugin = await loadPlugin();
		vars.set("--other-var", "keep");
		plugin.startSlideshow();

		plugin.stopSlideshow();

		expect([...vars.keys()]).toEqual(["--other-var"]);
	});

	it("停止後に再び開始すると、変数が改めて設定される", async () => {
		const plugin = await loadPlugin();
		plugin.startSlideshow();
		plugin.stopSlideshow();

		plugin.startSlideshow();

		for (const name of TRANSPARENCY_VARS) {
			expect(vars.has(name)).toBe(true);
		}
		expect(classes.has("background-slideshow-active")).toBe(true);
	});

	it("画像が0枚のときは、コンテナを挿入せず透過用のクラスと変数も付けない", async () => {
		const plugin = createPlugin();
		vi.spyOn(plugin, "loadData").mockResolvedValue({
			useRandomImages: false,
			images: [],
			duration: DURATION_SECONDS,
		});
		await plugin.loadSettings();

		plugin.startSlideshow();

		expect(body.children).toHaveLength(0);
		expect(classes.has("background-slideshow-active")).toBe(false);
		expect([...vars.keys()]).toEqual([]);
	});

	it("有効な画像が無いときも、コンテナを挿入しない", async () => {
		const plugin = createPlugin();
		vi.spyOn(plugin, "loadData").mockResolvedValue({
			useRandomImages: false,
			images: [{ path: "https://example.com/a.jpg", enabled: false }],
			duration: DURATION_SECONDS,
		});
		await plugin.loadSettings();

		plugin.startSlideshow();

		expect(body.children).toHaveLength(0);
		expect(classes.has("background-slideshow-active")).toBe(false);
	});
});

describe("フォルダ内の変更追従", () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	// onload() 後に onLayoutReady のコールバックを実行し、Vault のイベントハンドラを取り出す
	const loadPlugin = async (
		images: Record<string, unknown>[],
		enabled = true,
		options: FakeVaultOptions = {},
		useRandomImages = false,
	) => {
		const plugin = createPlugin(options);
		vi.spyOn(plugin, "loadData").mockResolvedValue({
			useRandomImages,
			enabled,
			images,
		});
		// 実体は DOM を触るため、呼ばれた回数だけを数える差し替えにする
		const start = vi
			.spyOn(plugin, "startSlideshow")
			.mockImplementation(() => {});
		await plugin.onload();
		const { workspace, vault } = plugin.app as unknown as {
			workspace: { onLayoutReady: Mock };
			vault: { on: Mock };
		};
		const onLayoutReady = workspace.onLayoutReady.mock.calls[0]?.[0] as
			| (() => void)
			| undefined;
		onLayoutReady?.();
		// レイアウト完了時の開始分は数えないようにする
		start.mockClear();
		return { plugin, start, vaultOn: vault.on };
	};

	const handler = (vaultOn: Mock, name: string) => {
		const call = vaultOn.mock.calls.find(([n]) => n === name);
		return call?.[1] as
			| ((file: TAbstractFile, oldPath?: string) => void)
			| undefined;
	};

	const folderImages = [{ type: "folder", path: "images", enabled: true }];

	it("レイアウト完了後に Vault の create / delete / rename を登録する", async () => {
		const { vaultOn } = await loadPlugin(folderImages);

		const names = vaultOn.mock.calls.map((call) => String(call[0]));
		expect(names).toEqual(
			expect.arrayContaining(["create", "delete", "rename"]),
		);
	});

	it("フォルダ内でファイルが作られると、続けて来た変更をまとめて1回だけ作り直す", async () => {
		const { start, vaultOn } = await loadPlugin(folderImages);
		const create = handler(vaultOn, "create");
		if (!create) throw new Error("create ハンドラがありません");

		create(makeFile("images/new.png"));
		create(makeFile("images/sub/new.png"));
		vi.advanceTimersByTime(999);
		expect(start).not.toHaveBeenCalled();

		vi.advanceTimersByTime(1);
		expect(start).toHaveBeenCalledTimes(1);
	});

	it("フォルダの外の変更では作り直さない", async () => {
		const { start, vaultOn } = await loadPlugin(folderImages);
		const create = handler(vaultOn, "create");
		if (!create) throw new Error("create ハンドラがありません");

		create(makeFile("other/new.png"));
		vi.advanceTimersByTime(2000);

		expect(start).not.toHaveBeenCalled();
	});

	it("フォルダ内の削除でも作り直す", async () => {
		const { start, vaultOn } = await loadPlugin(folderImages);
		const remove = handler(vaultOn, "delete");
		if (!remove) throw new Error("delete ハンドラがありません");

		remove(makeFile("images/old.png"));
		vi.advanceTimersByTime(1000);

		expect(start).toHaveBeenCalledTimes(1);
	});

	it("改名は新パスと旧パスの両方で判定し、フォルダ自身の改名も拾う", async () => {
		const { start, vaultOn } = await loadPlugin(folderImages);
		const rename = handler(vaultOn, "rename");
		if (!rename) throw new Error("rename ハンドラがありません");

		// フォルダ内への移動（新パスが内側）
		rename(makeFile("images/b.png"), "outside/b.png");
		vi.advanceTimersByTime(1000);
		expect(start).toHaveBeenCalledTimes(1);
		start.mockClear();

		// フォルダ内からの移動（旧パスが内側）
		rename(makeFile("outside/c.png"), "images/c.png");
		vi.advanceTimersByTime(1000);
		expect(start).toHaveBeenCalledTimes(1);
		start.mockClear();

		// フォルダ自身の改名
		rename(makeFolder("images-renamed"), "images");
		vi.advanceTimersByTime(1000);
		expect(start).toHaveBeenCalledTimes(1);
		start.mockClear();

		// 無関係の改名では動かない
		rename(makeFile("other/a.png"), "other/b.png");
		vi.advanceTimersByTime(1000);
		expect(start).not.toHaveBeenCalled();
	});

	it("フォルダ項目が無いときは変更しても何もしない", async () => {
		const { start, vaultOn } = await loadPlugin([
			{ type: "file", path: "images/a.png", enabled: true },
		]);
		const create = handler(vaultOn, "create");
		if (!create) throw new Error("create ハンドラがありません");

		create(makeFile("images/new.png"));
		vi.advanceTimersByTime(2000);

		expect(start).not.toHaveBeenCalled();
	});

	it("フォルダ項目が無効なら作り直さない", async () => {
		const { start, vaultOn } = await loadPlugin([
			{ type: "folder", path: "images", enabled: false },
		]);
		const create = handler(vaultOn, "create");
		if (!create) throw new Error("create ハンドラがありません");

		create(makeFile("images/new.png"));
		vi.advanceTimersByTime(2000);

		expect(start).not.toHaveBeenCalled();
	});

	it("現在のテーマで表示対象外のフォルダ内の変更では作り直さない", async () => {
		const { start, vaultOn } = await loadPlugin(
			[
				{ type: "folder", path: "images", enabled: true, theme: "dark" },
				{ type: "folder", path: "shared", enabled: true, theme: "both" },
			],
			true,
			{ darkMode: false },
		);
		const create = handler(vaultOn, "create");
		if (!create) throw new Error("create ハンドラがありません");

		// ライトテーマ中は theme: "dark" のフォルダは表示対象外
		create(makeFile("images/new.png"));
		vi.advanceTimersByTime(2000);
		expect(start).not.toHaveBeenCalled();

		// 表示対象のフォルダの変更では従来どおり作り直す
		create(makeFile("shared/new.png"));
		vi.advanceTimersByTime(1000);
		expect(start).toHaveBeenCalledTimes(1);
	});

	it("ダークテーマでは theme が \"light\" のフォルダ内の変更で作り直さない", async () => {
		const { start, vaultOn } = await loadPlugin(
			[{ type: "folder", path: "images", enabled: true, theme: "light" }],
			true,
			{ darkMode: true },
		);
		const create = handler(vaultOn, "create");
		if (!create) throw new Error("create ハンドラがありません");

		create(makeFile("images/new.png"));
		vi.advanceTimersByTime(2000);

		expect(start).not.toHaveBeenCalled();
	});

	it("スライドショーが無効なら、フォルダ内の変更があっても作り直さない", async () => {
		const { start, vaultOn } = await loadPlugin(folderImages, false);
		const create = handler(vaultOn, "create");
		if (!create) throw new Error("create ハンドラがありません");

		create(makeFile("images/new.png"));
		vi.advanceTimersByTime(2000);

		expect(start).not.toHaveBeenCalled();
	});

	it("ランダム画像モードでは、登録フォルダ内の変更があっても作り直さない", async () => {
		const { start, vaultOn } = await loadPlugin(folderImages, true, {}, true);
		const create = handler(vaultOn, "create");
		if (!create) throw new Error("create ハンドラがありません");

		create(makeFile("images/new.png"));
		vi.advanceTimersByTime(2000);

		expect(start).not.toHaveBeenCalled();
	});
});

describe("次へ・前へ・一時停止とシャッフル", () => {
	const DURATION_SECONDS = 10;
	let body: FakeElement;
	let loads: Deferred[];

	beforeEach(() => {
		vi.useFakeTimers();
		body = Object.assign(new FakeElement("body"), {
			classList: { add: () => {}, remove: () => {} },
			// createDiv は FakeElement 既定（子に追加する）を使う。
			// コンテナの挿入と透過色の一時要素の両方がこれを通る
		});
		body.style = Object.assign(body.style, {
			setProperty: () => {},
			removeProperty: () => {},
		});
		stubDom(body);
		vi.stubGlobal("window", globalThis);
		vi.stubGlobal("getComputedStyle", () => ({
			backgroundColor: "rgb(1, 2, 3)",
		}));

		loads = [];
		vi.mocked(loadImage).mockReset();
		vi.mocked(loadImage).mockImplementation(
			(img, url) =>
				new Promise<boolean>((resolve) => {
					(img as unknown as FakeElement).src = url;
					loads.push({ url, resolve });
				}),
		);
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	const start = async (data: Record<string, unknown>) => {
		const plugin = createPlugin();
		vi.spyOn(plugin, "loadData").mockResolvedValue({
			duration: DURATION_SECONDS,
			...data,
		});
		await plugin.loadSettings();
		plugin.startSlideshow();
		const container = body.children[0]!;
		return { plugin, container };
	};

	const visible = (container: FakeElement) =>
		container.children.map((layer) => layer.hasClass(LAYER_VISIBLE_CLASS));
	const srcs = (container: FakeElement) =>
		container.children.map((layer) => layer.querySelector("img")!.src);

	const tick = async () => {
		vi.advanceTimersByTime(DURATION_SECONDS * 1000);
		await Promise.resolve();
	};
	const settle = async (index: number, ok: boolean) => {
		loads[index]!.resolve(ok);
		// Promise.all の先にある切り替え処理まで、await の続きを実行させる
		for (let i = 0; i < 10; i++) await Promise.resolve();
	};

	const urlImages = [
		{ path: "https://example.com/a.jpg", enabled: true },
		{ path: "https://example.com/b.jpg", enabled: true },
		{ path: "https://example.com/c.jpg", enabled: true },
	];

	it("次へで次の画像へ進み、前へで直前の画像へ戻る", async () => {
		const { plugin } = await start({
			useRandomImages: false,
			images: urlImages,
		});

		const next1 = plugin.nextImage();
		expect(loads.map((l) => l.url)).toEqual(["https://example.com/b.jpg"]);
		await settle(0, true);
		await next1;

		const next2 = plugin.nextImage();
		expect(loads[1]!.url).toBe("https://example.com/c.jpg");
		await settle(1, true);
		await next2;

		const prev = plugin.previousImage();
		expect(loads[2]!.url).toBe("https://example.com/b.jpg");
		await settle(2, true);
		await prev;
	});

	it("先頭で前へを実行すると末尾へ戻り、末尾で次へを実行すると先頭に戻る", async () => {
		const { plugin } = await start({
			useRandomImages: false,
			images: urlImages,
		});

		const prev = plugin.previousImage();
		expect(loads[0]!.url).toBe("https://example.com/c.jpg");
		await settle(0, true);
		await prev;

		const next = plugin.nextImage();
		expect(loads[1]!.url).toBe("https://example.com/a.jpg");
		await settle(1, true);
		await next;
	});

	it("画像が1枚だけなら次へ・前へは何もしない", async () => {
		const { plugin } = await start({
			useRandomImages: false,
			images: [{ path: "https://example.com/a.jpg", enabled: true }],
		});

		await plugin.nextImage();
		await plugin.previousImage();

		expect(loads).toHaveLength(0);
	});

	it("手動で切り替えると、切り替えが成功した時点から次の自動切り替えまでの時間を数え直す", async () => {
		const { plugin } = await start({
			useRandomImages: false,
			images: urlImages,
		});

		vi.advanceTimersByTime(5_000);
		const pending = plugin.nextImage();
		await settle(0, true);
		await pending;

		// 数え直したので、切り替え成功から 10 秒たつまでは次を読み込まない
		vi.advanceTimersByTime(DURATION_SECONDS * 1000 - 100);
		expect(loads).toHaveLength(1);

		vi.advanceTimersByTime(100);
		expect(loads).toHaveLength(2);
		expect(loads[1]!.url).toBe("https://example.com/c.jpg");
	});

	it("手動切り替えが失敗したときはタイマーを数え直さない", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const { plugin } = await start({
			useRandomImages: false,
			images: urlImages,
		});

		vi.advanceTimersByTime(5_000);
		const pending = plugin.nextImage();
		await settle(0, false);
		await pending;

		// 元の時刻（開始から 10 秒）で自動切り替えが起きる
		vi.advanceTimersByTime(5_000);
		expect(loads).toHaveLength(2);
		expect(loads[1]!.url).toBe("https://example.com/b.jpg");
		warn.mockRestore();
	});

	it("一時停止すると自動切り替えだけが止まり、再実行で再開する", async () => {
		const { plugin } = await start({
			useRandomImages: false,
			images: urlImages,
		});

		plugin.togglePause();
		await tick();
		await tick();
		expect(loads).toHaveLength(0);

		plugin.togglePause();
		await tick();
		expect(loads).toHaveLength(1);
		expect(loads[0]!.url).toBe("https://example.com/b.jpg");
	});

	it("一時停止中でも次へ・前へは切り替わるが、タイマーは再開しない", async () => {
		const { plugin, container } = await start({
			useRandomImages: false,
			images: urlImages,
		});

		plugin.togglePause();
		const pending = plugin.nextImage();
		expect(loads[0]!.url).toBe("https://example.com/b.jpg");
		await settle(0, true);
		await pending;
		expect(visible(container)).toEqual([false, true]);

		// 手動切り替えしても一時停止は継続し、自動では進まない
		vi.advanceTimersByTime(DURATION_SECONDS * 2000);
		expect(loads).toHaveLength(1);
	});

	it("一時停止中に作り直しても一時停止は解除されず、自動切り替えは再開しない", async () => {
		const { plugin } = await start({
			useRandomImages: false,
			images: urlImages,
		});

		plugin.togglePause();
		plugin.startSlideshow();

		// 作り直したあとも自動切り替えは止まったまま
		await tick();
		await tick();
		expect(loads).toHaveLength(0);

		// 一時停止は維持されているが、手動の次へは使える
		const pending = plugin.nextImage();
		expect(loads[0]!.url).toBe("https://example.com/b.jpg");
		await settle(0, true);
		await pending;
	});

	it("読み込み中に一時停止すると、その読み込みが完了しても画像は切り替わらない", async () => {
		const { plugin, container } = await start({
			useRandomImages: false,
			images: urlImages,
		});

		// 自動切り替えの読み込みが始まったあとで一時停止する
		await tick();
		expect(loads).toHaveLength(1);
		plugin.togglePause();
		await settle(0, true);

		// 読み込みは完了したが、一時停止のため表示も番号も進まない
		expect(visible(container)).toEqual([true, false]);

		// 読み込み中フラグは残らないので、手動の次へはそのまま使える
		const pending = plugin.nextImage();
		expect(loads[1]!.url).toBe("https://example.com/b.jpg");
		await settle(1, true);
		await pending;
		expect(visible(container)).toEqual([false, true]);
	});

	it("動いていないときは次へ・前へ・一時停止を実行しても何もしない", async () => {
		const plugin = createPlugin();
		vi.spyOn(plugin, "loadData").mockResolvedValue({
			duration: DURATION_SECONDS,
			useRandomImages: false,
			images: urlImages,
		});
		await plugin.loadSettings();

		await plugin.nextImage();
		await plugin.previousImage();
		plugin.togglePause();

		expect(loads).toHaveLength(0);
		expect(body.children).toHaveLength(0);
	});

	it("停止したあとは次へ・前へ・一時停止を実行しても何もしない", async () => {
		const { plugin } = await start({
			useRandomImages: false,
			images: urlImages,
		});
		plugin.stopSlideshow();

		await plugin.nextImage();
		await plugin.previousImage();
		plugin.togglePause();

		expect(loads).toHaveLength(0);
	});

	it("シャッフル有効なら登録順とは異なり得る順で始まり、一周しても重複なく進む", async () => {
		// Math.random() = 0 のとき Fisher-Yates で [b, c, a] になる
		const random = vi.spyOn(Math, "random").mockReturnValue(0);
		const { container } = await start({
			useRandomImages: false,
			shuffleImages: true,
			images: urlImages,
		});

		expect(srcs(container)).toEqual(["https://example.com/b.jpg", ""]);

		for (let i = 0; i < 3; i++) {
			await tick();
			await settle(i, true);
		}

		expect(loads.map((l) => l.url)).toEqual([
			"https://example.com/c.jpg",
			"https://example.com/a.jpg",
			"https://example.com/b.jpg",
		]);
		random.mockRestore();
	});

	it("シャッフルが無効なら登録順のまま進む", async () => {
		const random = vi.spyOn(Math, "random").mockReturnValue(0);
		const { container } = await start({
			useRandomImages: false,
			shuffleImages: false,
			images: urlImages,
		});

		expect(srcs(container)).toEqual(["https://example.com/a.jpg", ""]);
		random.mockRestore();
	});

	it("ランダム画像モードでは表示した URL を履歴に覚え、前へで直前の画像へ戻れる", async () => {
		// URL が一意になるよう、呼ぶたびに増える乱数を返す
		let seed = 0;
		const random = vi
			.spyOn(Math, "random")
			.mockImplementation(() => (seed++ % 1000) / 1000);
		setScreen(1600, 900, 1);
		const { plugin } = await start({ useRandomImages: true });
		const url = (n: number) =>
			`https://picsum.photos/1600/900?random=${n}`;

		// 表示中は random=0。次へで random=1、さらに random=2 を履歴に足す
		await tick();
		expect(loads[0]!.url).toBe(url(1));
		await settle(0, true);
		const next1 = plugin.nextImage();
		expect(loads[1]!.url).toBe(url(2));
		await settle(1, true);
		await next1;

		// 前へで履歴を遡る
		const prev1 = plugin.previousImage();
		expect(loads[2]!.url).toBe(url(1));
		await settle(2, true);
		await prev1;
		const prev2 = plugin.previousImage();
		expect(loads[3]!.url).toBe(url(0));
		await settle(3, true);
		await prev2;

		// 履歴の先頭ではこれ以上戻れない
		await plugin.previousImage();
		expect(loads).toHaveLength(4);

		// 履歴の途中から次へを実行すると履歴内を進み、末尾では新しい URL を作る
		const next2 = plugin.nextImage();
		expect(loads[4]!.url).toBe(url(1));
		await settle(4, true);
		await next2;
		const next3 = plugin.nextImage();
		expect(loads[5]!.url).toBe(url(2));
		await settle(5, true);
		await next3;
		const next4 = plugin.nextImage();
		expect(loads[6]!.url).toBe(url(3));
		await settle(6, true);
		await next4;
		random.mockRestore();
	});

	it("ランダム画像モードの履歴は最大100件で、古いものから捨てる", async () => {
		let seed = 0;
		const random = vi
			.spyOn(Math, "random")
			.mockImplementation(() => (seed++ % 1000) / 1000);
		setScreen(1600, 900, 1);
		const { plugin } = await start({ useRandomImages: true });
		const url = (n: number) =>
			`https://picsum.photos/1600/900?random=${n}`;

		// 初期の1件に100件足して履歴は101件分 → 先頭の random=0 が捨てられる
		for (let i = 0; i < 100; i++) {
			const pending = plugin.nextImage();
			await settle(i, true);
			await pending;
		}
		expect(loads).toHaveLength(100);
		expect(loads[99]!.url).toBe(url(100));

		// 戻れるのは random=1 まで（99回分）
		for (let i = 0; i < 99; i++) {
			const pending = plugin.previousImage();
			await settle(100 + i, true);
			await pending;
		}
		expect(loads).toHaveLength(199);
		expect(loads[198]!.url).toBe(url(1));

		await plugin.previousImage();
		expect(loads).toHaveLength(199);
		random.mockRestore();
	});
});

describe("コマンド登録", () => {
	const loadPlugin = async () => {
		const plugin = createPlugin();
		vi.spyOn(plugin, "loadData").mockResolvedValue({
			useRandomImages: false,
			images: [],
		});
		const addCommand = vi.spyOn(plugin, "addCommand");
		await plugin.onload();
		const commands = new Map(
			addCommand.mock.calls.map(
				([command]) =>
					[
						(command as { id: string }).id,
						command as { callback: () => void },
					] as const,
			),
		);
		return { plugin, commands };
	};

	it("next-image / previous-image / toggle-pause を登録する", async () => {
		const { commands } = await loadPlugin();

		expect([...commands.keys()]).toEqual(
			expect.arrayContaining([
				"toggle-slideshow",
				"next-image",
				"previous-image",
				"toggle-pause",
			]),
		);
	});

	it("各コマンドがスライドショーの操作につながっている", async () => {
		const { plugin, commands } = await loadPlugin();
		const nextImage = vi
			.spyOn(plugin, "nextImage")
			.mockResolvedValue(undefined);
		const previousImage = vi
			.spyOn(plugin, "previousImage")
			.mockResolvedValue(undefined);
		const togglePause = vi
			.spyOn(plugin, "togglePause")
			.mockImplementation(() => {});

		commands.get("next-image")!.callback();
		commands.get("previous-image")!.callback();
		commands.get("toggle-pause")!.callback();

		expect(nextImage).toHaveBeenCalledTimes(1);
		expect(previousImage).toHaveBeenCalledTimes(1);
		expect(togglePause).toHaveBeenCalledTimes(1);
	});
});

describe("画面が見えていない間の停止と再開", () => {
	const DURATION_SECONDS = 10;
	// main.ts が可視性ハンドラに使っている debounce の待ち時間
	const VISIBILITY_DEBOUNCE_MS = 100;
	let body: FakeElement;
	let doc: FakeDocument;
	let loads: Deferred[];

	beforeEach(() => {
		vi.useFakeTimers();
		body = Object.assign(new FakeElement("body"), {
			classList: { add: () => {}, remove: () => {} },
			// createDiv は FakeElement 既定（子に追加する）を使う。
			// コンテナの挿入と透過色の一時要素の両方がこれを通る
		});
		body.style = Object.assign(body.style, {
			setProperty: () => {},
			removeProperty: () => {},
		});
		doc = stubDom(body);
		vi.stubGlobal("window", globalThis);
		vi.stubGlobal("getComputedStyle", () => ({
			backgroundColor: "rgb(1, 2, 3)",
		}));

		loads = [];
		vi.mocked(loadImage).mockReset();
		vi.mocked(loadImage).mockImplementation(
			(img, url) =>
				new Promise<boolean>((resolve) => {
					(img as unknown as FakeElement).src = url;
					loads.push({ url, resolve });
				}),
		);
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	const urlImages = [
		{ path: "https://example.com/a.jpg", enabled: true },
		{ path: "https://example.com/b.jpg", enabled: true },
		{ path: "https://example.com/c.jpg", enabled: true },
	];

	// onload を実行し、レイアウト完了のコールバックを取り出す。
	// 可視性イベントは doc / doc.defaultView に張られたリスナーから発火させる
	const loadPlugin = async (data: Record<string, unknown> = {}) => {
		const plugin = createPlugin();
		vi.spyOn(plugin, "loadData").mockResolvedValue({
			duration: DURATION_SECONDS,
			useRandomImages: false,
			images: urlImages,
			...data,
		});
		await plugin.onload();
		const { workspace } = plugin.app as unknown as {
			workspace: { onLayoutReady: Mock };
		};
		const onLayoutReady = workspace.onLayoutReady.mock.calls[0]?.[0] as
			| (() => void)
			| undefined;
		return {
			plugin,
			layoutReady: () => onLayoutReady?.(),
		};
	};

	const visible = (container: FakeElement) =>
		container.children.map((layer) => layer.hasClass(LAYER_VISIBLE_CLASS));

	const tick = async () => {
		vi.advanceTimersByTime(DURATION_SECONDS * 1000);
		await Promise.resolve();
	};
	const settle = async (index: number, ok: boolean) => {
		loads[index]!.resolve(ok);
		// Promise.all の先にある切り替え処理まで、await の続きを実行させる
		for (let i = 0; i < 10; i++) await Promise.resolve();
	};

	// イベントを発生させ、debounce の待ち時間を進めてハンドラを実行する。
	// blur / focus はウィンドウ側のリスナーに届く
	const fire = async (type: string, onWindow = false) => {
		if (onWindow) doc.fireWindow(type);
		else doc.fire(type);
		await vi.advanceTimersByTimeAsync(VISIBILITY_DEBOUNCE_MS + 50);
	};

	const hide = () => {
		doc.hidden = true;
		return fire("visibilitychange");
	};
	const show = () => {
		doc.hidden = false;
		return fire("visibilitychange");
	};

	it("visibilitychange を document に、blur・focus をそのウィンドウに登録する", async () => {
		await loadPlugin();

		expect(doc.listeners.map((l) => l.type)).toEqual(["visibilitychange"]);
		expect(doc.winListeners.map((l) => l.type)).toEqual(
			expect.arrayContaining(["blur", "focus"]),
		);
	});

	it("非表示になるとタイマーが止まり、表示に戻ると新しく数え直して再開する", async () => {
		const { layoutReady } = await loadPlugin();
		layoutReady();
		const container = body.children[0]!;

		await tick();
		expect(loads).toHaveLength(1);
		await settle(0, true);

		await hide();
		await vi.advanceTimersByTimeAsync(DURATION_SECONDS * 3000);
		expect(loads).toHaveLength(1);

		await show();
		// タイマーは数え直されるので、戻った直後には切り替わらない
		await vi.advanceTimersByTimeAsync(DURATION_SECONDS * 1000 - 100);
		expect(loads).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(100);
		expect(loads).toHaveLength(2);
		expect(loads[1]!.url).toBe("https://example.com/c.jpg");

		// コンテナは作り直されず、実行中のものがそのまま残る
		expect(body.children[0]).toBe(container);
	});

	it("フォーカスが外れても非表示とみなし、フォーカスが戻ると再開する", async () => {
		const { layoutReady } = await loadPlugin();
		layoutReady();

		doc.focused = false;
		await fire("blur", true);
		await vi.advanceTimersByTimeAsync(DURATION_SECONDS * 3000);
		expect(loads).toHaveLength(0);

		doc.focused = true;
		await fire("focus", true);
		await tick();
		expect(loads).toHaveLength(1);
	});

	it("非表示中の開始はコンテナを作らず、表示に戻るまで最初の画像も読み込まない", async () => {
		doc.hidden = true;
		const { layoutReady } = await loadPlugin();
		layoutReady();

		expect(body.children).toHaveLength(0);
		expect(loads).toHaveLength(0);

		await show();

		expect(body.children).toHaveLength(1);
		expect(
			body.children[0]!.children[0]!.querySelector("img")!.src,
		).toBe("https://example.com/a.jpg");
	});

	it("非表示中に停止してから表示へ戻っても、スライドショーは再開しない", async () => {
		doc.hidden = true;
		const { plugin, layoutReady } = await loadPlugin();
		layoutReady();
		plugin.stopSlideshow();

		await show();

		expect(body.children).toHaveLength(0);
		await vi.advanceTimersByTimeAsync(DURATION_SECONDS * 2000);
		expect(loads).toHaveLength(0);
	});

	it("一時停止したまま非表示になり表示に戻っても、タイマーは再開しない", async () => {
		const { plugin, layoutReady } = await loadPlugin();
		layoutReady();
		plugin.togglePause();

		await hide();
		await show();
		await vi.advanceTimersByTimeAsync(DURATION_SECONDS * 3000);

		expect(loads).toHaveLength(0);
	});

	it("非表示の間はコンテナに is-paused が付き、拡大アニメーションも止まる", async () => {
		const { layoutReady } = await loadPlugin({
			imageEffect: "slow-zoom",
		});
		layoutReady();
		const container = body.children[0]!;

		expect(container.hasClass(CONTAINER_PAUSED_CLASS)).toBe(false);

		await hide();
		expect(container.hasClass(CONTAINER_PAUSED_CLASS)).toBe(true);

		await show();
		expect(container.hasClass(CONTAINER_PAUSED_CLASS)).toBe(false);
	});

	it("一時停止したまま非表示になり表示に戻っても、is-paused は付いたまま", async () => {
		const { plugin, layoutReady } = await loadPlugin({
			imageEffect: "slow-zoom",
		});
		layoutReady();
		const container = body.children[0]!;
		plugin.togglePause();

		await hide();
		expect(container.hasClass(CONTAINER_PAUSED_CLASS)).toBe(true);

		await show();
		expect(container.hasClass(CONTAINER_PAUSED_CLASS)).toBe(true);
	});

	it("非表示中に一時停止を解除しても、表示に戻るまでタイマーは動かない", async () => {
		const { plugin, layoutReady } = await loadPlugin();
		layoutReady();

		await hide();
		plugin.togglePause();
		await show();
		await vi.advanceTimersByTimeAsync(DURATION_SECONDS * 3000);
		expect(loads).toHaveLength(0);

		// もう一度隠して解除すると、表示に戻ってからタイマーが動く
		await hide();
		plugin.togglePause();
		await vi.advanceTimersByTimeAsync(DURATION_SECONDS * 3000);
		expect(loads).toHaveLength(0);

		await show();
		await tick();
		expect(loads).toHaveLength(1);
	});

	it("読み込み中に非表示になってもその読み込みは完了するが、新しい読み込みは起きない", async () => {
		const { layoutReady } = await loadPlugin();
		layoutReady();
		const container = body.children[0]!;

		await tick();
		expect(loads).toHaveLength(1);

		await hide();
		await settle(0, true);
		expect(visible(container)).toEqual([false, true]);

		await vi.advanceTimersByTimeAsync(DURATION_SECONDS * 3000);
		expect(loads).toHaveLength(1);
	});

	it("非表示の間は次へ・前へによる切り替えも行わない", async () => {
		const { plugin, layoutReady } = await loadPlugin();
		layoutReady();

		await hide();
		await plugin.nextImage();
		await plugin.previousImage();

		expect(loads).toHaveLength(0);
	});

	it("onunload で待ち中の可視性ハンドラはキャンセルされ、あとから実行されない", async () => {
		doc.hidden = true;
		const { plugin, layoutReady } = await loadPlugin();
		layoutReady();
		expect(body.children).toHaveLength(0);

		// 表示に戻るイベントを起こすが、debounce の待ち時間の途中で unload する
		doc.hidden = false;
		doc.fire("visibilitychange");
		await vi.advanceTimersByTimeAsync(50);
		plugin.onunload();
		await vi.advanceTimersByTimeAsync(500);

		expect(body.children).toHaveLength(0);
		expect(loads).toHaveLength(0);
	});
});

describe("ポップアウトウィンドウへの反映", () => {
	const DURATION_SECONDS = 10;
	const ACTIVE_CLASS = "background-slideshow-active";

	// document ごとの透過の記録（body の CSS 変数とクラス）
	const tracked = new Map<
		FakeDocument,
		{ vars: Map<string, string>; classes: Set<string> }
	>();

	const makeTrackedDoc = () => {
		const vars = new Map<string, string>();
		const classes = new Set<string>();
		const body = Object.assign(new FakeElement("body"), {
			classList: {
				add: (c: string) => classes.add(c),
				remove: (c: string) => classes.delete(c),
				contains: (c: string) => classes.has(c),
			},
		});
		body.style = Object.assign(body.style, {
			setProperty: (n: string, v: string) => {
				vars.set(n, v);
			},
			removeProperty: (n: string) => {
				vars.delete(n);
			},
		});
		const doc = new FakeDocument(body);
		tracked.set(doc, { vars, classes });
		return doc;
	};

	let mainDoc: FakeDocument;
	let popDoc: FakeDocument;
	let loads: Deferred[];

	beforeEach(() => {
		vi.useFakeTimers();
		tracked.clear();
		mainDoc = makeTrackedDoc();
		popDoc = makeTrackedDoc();
		stubbedDocs = [mainDoc];
		vi.stubGlobal("window", globalThis);
		vi.stubGlobal("getComputedStyle", () => ({
			backgroundColor: "rgb(1, 2, 3)",
		}));

		loads = [];
		vi.mocked(loadImage).mockReset();
		vi.mocked(loadImage).mockImplementation(
			(img, url) =>
				new Promise<boolean>((resolve) => {
					(img as unknown as FakeElement).src = url;
					loads.push({ url, resolve });
				}),
		);
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	const urlImages = [
		{ path: "https://example.com/a.jpg", enabled: true },
		{ path: "https://example.com/b.jpg", enabled: true },
		{ path: "https://example.com/c.jpg", enabled: true },
	];

	// onload まで進めて window-open / window-close のハンドラを登録し、
	// スライドショーを開始する
	const start = async (docs?: FakeDocument[]) => {
		const plugin = createPlugin(docs ? { docs } : {});
		vi.spyOn(plugin, "loadData").mockResolvedValue({
			duration: DURATION_SECONDS,
			useRandomImages: false,
			images: urlImages,
		});
		await plugin.onload();
		plugin.startSlideshow();
		return plugin;
	};

	// workspace.on に登録された window-open / window-close のハンドラを取り出す
	const windowHandler = (
		plugin: BackgroundSlideshowPlugin,
		name: string,
	) => {
		const { workspace } = plugin.app as unknown as {
			workspace: { on: Mock };
		};
		const call = workspace.on.mock.calls.find(([n]) => n === name);
		if (!call) throw new Error(`${name} ハンドラがありません`);
		return call[1] as (win: { doc: FakeDocument }) => void;
	};

	const containerOf = (doc: FakeDocument) => doc.body.children[0];
	const visible = (container: FakeElement) =>
		container.children.map((layer) => layer.hasClass(LAYER_VISIBLE_CLASS));
	const imgSrcOf = (container: FakeElement, layerIndex: number) =>
		container.children[layerIndex]!.querySelector("img")!.src;

	const tick = async () => {
		vi.advanceTimersByTime(DURATION_SECONDS * 1000);
		await Promise.resolve();
	};
	const settle = async (index: number, ok: boolean) => {
		loads[index]!.resolve(ok);
		// Promise.all の先にある切り替え処理まで、await の続きを実行させる
		for (let i = 0; i < 10; i++) await Promise.resolve();
	};

	it("起動時に開いている全ウィンドウに背景と透過を付ける", async () => {
		await start([mainDoc, popDoc]);

		for (const doc of [mainDoc, popDoc]) {
			const container = containerOf(doc)!;
			expect(container.className).toBe("background-slideshow-container");
			expect(visible(container)).toEqual([true, false]);
			expect(imgSrcOf(container, 0)).toBe("https://example.com/a.jpg");
			expect(tracked.get(doc)!.classes.has(ACTIVE_CLASS)).toBe(true);
			expect(tracked.get(doc)!.vars.has("--background-transparent")).toBe(
				true,
			);
		}
	});

	it("実行中に window-open すると、新しいウィンドウにも現在の画像と透過が付く", async () => {
		const plugin = await start();
		expect(popDoc.body.children).toHaveLength(0);

		// b.jpg に切り替えてからポップアウトを開く
		await tick();
		await settle(0, true);

		windowHandler(plugin, "window-open")({ doc: popDoc });

		const container = containerOf(popDoc)!;
		expect(visible(container)).toEqual([true, false]);
		expect(imgSrcOf(container, 0)).toBe("https://example.com/b.jpg");
		expect(tracked.get(popDoc)!.classes.has(ACTIVE_CLASS)).toBe(true);
		expect(
			tracked.get(popDoc)!.vars.has("--background-transparent"),
		).toBe(true);
		// 可視性の監視も新しいウィンドウに張られる
		expect(popDoc.listeners.map((l) => l.type)).toEqual([
			"visibilitychange",
		]);
	});

	it("停止中に window-open しても背景は付かず、開始時にまとめて付く", async () => {
		const plugin = createPlugin();
		vi.spyOn(plugin, "loadData").mockResolvedValue({
			duration: DURATION_SECONDS,
			useRandomImages: false,
			images: urlImages,
		});
		await plugin.onload();

		// スライドショー未開始の間にポップアウトが開く
		windowHandler(plugin, "window-open")({ doc: popDoc });
		expect(popDoc.body.children).toHaveLength(0);

		// ポップアウトの leaf も列挙されるようになってから開始
		stubbedDocs = [mainDoc, popDoc];
		plugin.startSlideshow();

		expect(containerOf(popDoc)!.className).toBe(
			"background-slideshow-container",
		);
	});

	it("切り替えは全ウィンドウに同じ URL を読み込ませ、同じタイミングで切り替わる", async () => {
		await start([mainDoc, popDoc]);

		await tick();
		expect(loads.map((l) => l.url)).toEqual([
			"https://example.com/b.jpg",
			"https://example.com/b.jpg",
		]);
		await settle(0, true);
		await settle(1, true);

		expect(visible(containerOf(mainDoc)!)).toEqual([false, true]);
		expect(visible(containerOf(popDoc)!)).toEqual([false, true]);
	});

	it("片方で読み込みが失敗してももう片方は切り替わり、次回の切り替えで同期し直す", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		await start([mainDoc, popDoc]);

		await tick();
		await settle(0, true);
		await settle(1, false);

		// メインだけ切り替わり、ポップアウトは前の画像を表示し続ける
		expect(visible(containerOf(mainDoc)!)).toEqual([false, true]);
		expect(visible(containerOf(popDoc)!)).toEqual([true, false]);

		await tick();
		expect(loads.slice(2).map((l) => l.url)).toEqual([
			"https://example.com/c.jpg",
			"https://example.com/c.jpg",
		]);
		await settle(2, true);
		await settle(3, true);

		expect(imgSrcOf(containerOf(mainDoc)!, 0)).toBe(
			"https://example.com/c.jpg",
		);
		expect(visible(containerOf(mainDoc)!)).toEqual([true, false]);
		expect(imgSrcOf(containerOf(popDoc)!, 1)).toBe(
			"https://example.com/c.jpg",
		);
		expect(visible(containerOf(popDoc)!)).toEqual([false, true]);
		warn.mockRestore();
	});

	it("window-close で閉じたウィンドウだけ背景と透過が外れ、監視も解除される", async () => {
		const plugin = await start([mainDoc, popDoc]);
		const popContainer = containerOf(popDoc)!;

		windowHandler(plugin, "window-close")({ doc: popDoc });

		expect(popContainer.removed).toBe(true);
		expect([...tracked.get(popDoc)!.vars.keys()]).toEqual([]);
		expect(tracked.get(popDoc)!.classes.has(ACTIVE_CLASS)).toBe(false);
		expect(popDoc.listeners).toHaveLength(0);
		expect(popDoc.winListeners).toHaveLength(0);

		// メインウィンドウの表示には影響しない
		expect(containerOf(mainDoc)!.removed).toBe(false);
		expect(tracked.get(mainDoc)!.classes.has(ACTIVE_CLASS)).toBe(true);

		// 以降の切り替えはメインだけが読み込む
		await tick();
		expect(loads).toHaveLength(1);
	});

	it("停止すると全ウィンドウから背景と透過が外れる", async () => {
		const plugin = await start([mainDoc, popDoc]);
		const mainContainer = containerOf(mainDoc)!;
		const popContainer = containerOf(popDoc)!;

		plugin.stopSlideshow();

		expect(mainContainer.removed).toBe(true);
		expect(popContainer.removed).toBe(true);
		for (const doc of [mainDoc, popDoc]) {
			expect(tracked.get(doc)!.classes.has(ACTIVE_CLASS)).toBe(false);
			expect([...tracked.get(doc)!.vars.keys()]).toEqual([]);
		}
	});

	it("どれかのウィンドウが見えていれば、メインが隠れても動き続ける", async () => {
		await start([mainDoc, popDoc]);

		// メインだけフォーカスを失った状態では、ポップアウトが見えているので動く
		mainDoc.focused = false;
		mainDoc.fireWindow("blur");
		await vi.advanceTimersByTimeAsync(150);

		await tick();
		expect(loads).toHaveLength(2);
	});
});
