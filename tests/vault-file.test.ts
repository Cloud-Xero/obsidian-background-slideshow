import { describe, expect, it } from "vitest";
import { TAbstractFile, TFile, TFolder, type App } from "obsidian";
import {
	collectFolderImages,
	findVaultFile,
	findVaultFolder,
	isImageFile,
	isPathWithinFolder,
} from "../src/vault-file";

const makeFile = (path: string, extension = ""): TFile => {
	const file = new TFile();
	file.path = path;
	file.name = path.split("/").pop() ?? path;
	file.extension = extension || (path.split(".").pop() ?? "");
	return file;
};

const makeFolder = (path: string, children: TAbstractFile[] = []): TFolder => {
	const folder = new TFolder();
	folder.path = path;
	folder.name = path.split("/").pop() ?? path;
	folder.children = children;
	return folder;
};

const makeApp = (
	entries: Record<string, TAbstractFile>,
	folders: TFolder[] = [],
) =>
	({
		vault: {
			getAbstractFileByPath: (path: string) => entries[path] ?? null,
			getFolderByPath: (path: string) =>
				folders.find((folder) => folder.path === path) ?? null,
			getAllFolders: () => folders,
		},
	}) as unknown as App;

describe("findVaultFile", () => {
	it("Vault にあるファイルを返す", () => {
		const file = makeFile("images/a.png");
		const app = makeApp({ "images/a.png": file });

		expect(findVaultFile(app, "images/a.png")).toBe(file);
	});

	it("先頭の / や重複した / を正規化して探す", () => {
		const file = makeFile("images/a.png");
		const app = makeApp({ "images/a.png": file });

		expect(findVaultFile(app, "/images//a.png")).toBe(file);
	});

	it("Vault に無いパスは null を返す", () => {
		expect(findVaultFile(makeApp({}), "/outside/a.png")).toBeNull();
	});

	it("フォルダを指しているときは null を返す", () => {
		const folder = makeFolder("images");
		const app = makeApp({ images: folder });

		expect(findVaultFile(app, "images")).toBeNull();
	});
});

describe("isImageFile", () => {
	it("拡張子の大文字と小文字は区別しない", () => {
		expect(isImageFile(makeFile("a.png"))).toBe(true);
		expect(isImageFile(makeFile("b.JPG"))).toBe(true);
		expect(isImageFile(makeFile("c.HEIC"))).toBe(true);
	});

	it("画像でない拡張子は false を返す", () => {
		expect(isImageFile(makeFile("a.md"))).toBe(false);
		expect(isImageFile(makeFile("b.txt"))).toBe(false);
		expect(isImageFile(makeFile("c"))).toBe(false);
	});
});

describe("findVaultFolder", () => {
	it("Vault にあるフォルダを返す", () => {
		const folder = makeFolder("images");
		const app = makeApp({}, [folder]);

		expect(findVaultFolder(app, "images")).toBe(folder);
	});

	it("Vault に無いパスとファイルを指すパスは null を返す", () => {
		const app = makeApp({}, [makeFolder("images")]);

		expect(findVaultFolder(app, "missing")).toBeNull();
	});

	it("ルートフォルダは対象外なので null を返す", () => {
		const root = makeFolder("/");
		const app = makeApp({}, [root]);

		expect(findVaultFolder(app, "/")).toBeNull();
	});
});

describe("collectFolderImages", () => {
	it("フォルダとサブフォルダにある画像をパス順に集める", () => {
		const sub = makeFolder("images/sub", [
			makeFile("images/sub/c.png"),
			makeFile("images/sub/note.md"),
		]);
		const folder = makeFolder("images", [
			makeFile("images/b.png"),
			sub,
			makeFile("images/a.jpg"),
		]);

		expect(collectFolderImages(folder).map((f) => f.path)).toEqual([
			"images/a.jpg",
			"images/b.png",
			"images/sub/c.png",
		]);
	});

	it("画像が無いフォルダは空配列を返す", () => {
		const folder = makeFolder("docs", [makeFile("docs/a.md")]);

		expect(collectFolderImages(folder)).toEqual([]);
	});
});

describe("isPathWithinFolder", () => {
	it("フォルダの内側のパスは true を返す", () => {
		expect(isPathWithinFolder("images/a.png", "images")).toBe(true);
		expect(isPathWithinFolder("images/sub/a.png", "images")).toBe(true);
	});

	it("フォルダ自身のパスも true を返す（改名・削除を拾うため）", () => {
		expect(isPathWithinFolder("images", "images")).toBe(true);
	});

	it("外側のパスと、前方一致だけの別フォルダは false を返す", () => {
		expect(isPathWithinFolder("other/a.png", "images")).toBe(false);
		expect(isPathWithinFolder("images2/a.png", "images")).toBe(false);
	});

	it("ルート指定は常に false を返す", () => {
		expect(isPathWithinFolder("images/a.png", "/")).toBe(false);
		expect(isPathWithinFolder("images/a.png", "")).toBe(false);
	});
});
