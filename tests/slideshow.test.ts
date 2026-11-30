import { afterEach, describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";
import { collectWorkspaceDocuments } from "../src/slideshow";

// leaf が返すコンテナの最小形。getContainer().doc から document を取り出す
const makeLeaf = (doc: Document | undefined) => ({
	getContainer: () => (doc ? { doc } : undefined),
});

const makeApp = (leaves: ReturnType<typeof makeLeaf>[]): App =>
	({
		workspace: {
			iterateAllLeaves: (cb: (leaf: ReturnType<typeof makeLeaf>) => void) => {
				for (const leaf of leaves) cb(leaf);
			},
		},
	}) as unknown as App;

describe("collectWorkspaceDocuments", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("各 leaf の document を重複なく集める", () => {
		const docA = {} as Document;
		const docB = {} as Document;
		const app = makeApp([
			makeLeaf(docA),
			makeLeaf(docA), // 同じウィンドウの別 leaf。重複排除されるはず
			makeLeaf(docB),
		]);

		expect(collectWorkspaceDocuments(app)).toEqual([docA, docB]);
	});

	it("getContainer() や doc が取れない leaf は無視する", () => {
		const docA = {} as Document;
		const app = makeApp([makeLeaf(undefined), makeLeaf(docA)]);

		expect(collectWorkspaceDocuments(app)).toEqual([docA]);
	});

	it("leaf が1つも無いときは activeDocument にフォールバックする", () => {
		const fallbackDoc = {} as Document;
		vi.stubGlobal("activeDocument", fallbackDoc);
		const app = makeApp([]);

		expect(collectWorkspaceDocuments(app)).toEqual([fallbackDoc]);
	});

	it("leaf が無く activeDocument も無いときは空配列を返す", () => {
		const app = makeApp([]);

		expect(collectWorkspaceDocuments(app)).toEqual([]);
	});
});
