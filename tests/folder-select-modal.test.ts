import { describe, expect, it, vi } from "vitest";
import { TFolder, type App } from "obsidian";
import { FolderSelectModal } from "../src/ui/folder-select-modal";

// onOpen() が使う分だけを持つ、DOM 要素の簡易版
class FakeEl {
	cls: string[] = [];
	text = "";
	children: FakeEl[] = [];
	handlers: Record<string, () => void> = {};
	value = "";
	shown = true;

	constructor(
		public tag: string,
		opts: { cls?: string; text?: string } = {},
	) {
		this.cls = opts.cls ? opts.cls.split(" ") : [];
		this.text = opts.text ?? "";
	}
	private add(tag: string, opts: { cls?: string; text?: string } = {}) {
		const el = new FakeEl(tag, opts);
		this.children.push(el);
		return el;
	}
	empty() {
		this.children = [];
	}
	createEl(tag: string, opts?: { cls?: string; text?: string }) {
		return this.add(tag, opts);
	}
	createDiv(opts?: { cls?: string }) {
		return this.add("div", opts);
	}
	createSpan(opts?: { cls?: string; text?: string }) {
		return this.add("span", opts);
	}
	toggle(show: boolean) {
		this.shown = show;
	}
	addEventListener(name: string, handler: () => void) {
		this.handlers[name] = handler;
	}
	find(cls: string): FakeEl[] {
		return [
			...(this.cls.includes(cls) ? [this] : []),
			...this.children.flatMap((c) => c.find(cls)),
		];
	}
}

const folder = (path: string): TFolder => {
	const f = new TFolder();
	f.path = path;
	f.name = path.split("/").pop() ?? path;
	return f;
};

function openModal(
	folders: TFolder[],
	onChoose = vi.fn(),
	registeredPaths: string[] = [],
) {
	const app = {
		vault: { getAllFolders: () => folders },
	} as unknown as App;
	const modal = new FolderSelectModal(app, onChoose, registeredPaths);
	const contentEl = new FakeEl("div");
	Object.assign(modal, { contentEl });
	modal.onOpen();
	return { modal, contentEl, onChoose };
}

const items = (contentEl: FakeEl) =>
	contentEl.find("background-slideshow-select-item");
const pathOf = (item: FakeEl) => item.children[0]!.text;
const search = (contentEl: FakeEl, value: string) => {
	const input = contentEl.find("background-slideshow-select-search")[0]!;
	input.value = value;
	input.handlers["input"]!();
};

describe("FolderSelectModal", () => {
	const folders = [
		folder("photos"),
		folder("images"),
		folder("images/sub"),
		folder("/"), // ルート
	];

	it("ルート以外のフォルダをパス順に並べ、一覧とボタン領域に専用クラスを付ける", () => {
		const { contentEl } = openModal(folders);

		const rows = items(contentEl);
		expect(rows.map(pathOf)).toEqual([
			"images",
			"images/sub",
			"photos",
		]);
		expect(contentEl.find("background-slideshow-select-list")).toHaveLength(1);
		expect(contentEl.find("background-slideshow-modal-buttons")).toHaveLength(
			1,
		);
	});

	it("フォルダの行をクリックすると、そのフォルダが選ばれて閉じる", () => {
		const { contentEl, onChoose, modal } = openModal(folders);
		const close = vi.spyOn(modal, "close");

		items(contentEl)[1]!.handlers["click"]!();

		expect(onChoose).toHaveBeenCalledTimes(1);
		expect(onChoose).toHaveBeenCalledWith(folders[2]);
		expect(close).toHaveBeenCalled();
	});

	it("登録済みのフォルダは Already added と表示し、クリックできない", () => {
		const { contentEl, onChoose } = openModal(folders, vi.fn(), ["images"]);
		const [registered, fresh] = items(contentEl);

		expect(registered!.cls).toContain("is-registered");
		expect(registered!.handlers["click"]).toBeUndefined();
		expect(
			registered!.find("background-slideshow-select-registered")[0]?.text,
		).toBe("Already added");
		registered!.handlers["click"]?.();
		expect(onChoose).not.toHaveBeenCalled();

		expect(fresh!.cls).not.toContain("is-registered");
		expect(fresh!.handlers["click"]).toBeDefined();
	});

	it("検索語でパスに一致する行だけを残す", () => {
		const { contentEl } = openModal(folders);

		search(contentEl, "SUB");
		const visible = items(contentEl)
			.filter((item) => item.shown)
			.map(pathOf);
		expect(visible).toEqual(["images/sub"]);

		search(contentEl, "");
		expect(items(contentEl).filter((item) => item.shown)).toHaveLength(3);
	});
});
