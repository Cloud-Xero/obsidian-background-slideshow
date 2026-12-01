import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../src/settings";
import {
	applyTransparency,
	isTransparencyActive,
	removeTransparency,
	TRANSPARENCY_ACTIVE_CLASS,
	TRANSPARENCY_VARS,
} from "../src/transparency";

const settings = {
	...DEFAULT_SETTINGS,
	paneOpacity: 0.1,
	uiOpacity: 0.2,
	tabOpacity: 0.3,
};

describe("transparency", () => {
	let classes: Set<string>;
	let vars: Map<string, string>;
	let probeRemoved: boolean;
	let probeStyles: Record<string, string>;
	// 適用先の document。body と、そのウィンドウの getComputedStyle を持つ
	let doc: Document;

	const stubColor = (backgroundColor: string) => {
		(
			doc.defaultView as unknown as {
				getComputedStyle: () => { backgroundColor: string };
			}
		).getComputedStyle = () => ({ backgroundColor });
	};

	beforeEach(() => {
		classes = new Set();
		vars = new Map();
		probeRemoved = false;
		probeStyles = {};
		doc = {
			body: {
				classList: {
					add: (c: string) => classes.add(c),
					remove: (c: string) => classes.delete(c),
					contains: (c: string) => classes.has(c),
				},
				style: {
					setProperty: (n: string, v: string) => vars.set(n, v),
					removeProperty: (n: string) => vars.delete(n),
				},
				createDiv: () => ({
					setCssStyles: (styles: Record<string, string>) => {
						Object.assign(probeStyles, styles);
					},
					remove: () => {
						probeRemoved = true;
					},
				}),
			},
			defaultView: {
				getComputedStyle: () => ({ backgroundColor: "" }),
			},
		} as unknown as Document;
		stubColor("rgb(1, 2, 3)");
	});

	it("3つの CSS 変数に、背景色と各不透明度を組み合わせた値を設定する", () => {
		applyTransparency(doc, settings);

		expect(vars.get("--background-transparent")).toBe("rgba(1, 2, 3, 0.1)");
		expect(vars.get("--background-partially-transparent")).toBe(
			"rgba(1, 2, 3, 0.2)",
		);
		expect(vars.get("--background-tabs-transparent")).toBe(
			"rgba(1, 2, 3, 0.3)",
		);
	});

	it("適用すると有効フラグが立ち、色取得用の一時要素は取り除かれる", () => {
		expect(isTransparencyActive(doc)).toBe(false);

		applyTransparency(doc, settings);

		expect(isTransparencyActive(doc)).toBe(true);
		expect(classes.has(TRANSPARENCY_ACTIVE_CLASS)).toBe(true);
		expect(probeRemoved).toBe(true);
	});

	it("色の計算は対象 document のウィンドウにやらせる", () => {
		const getComputedStyle = vi.fn(() => ({
			backgroundColor: "rgb(9, 9, 9)",
		}));
		(
			doc.defaultView as unknown as {
				getComputedStyle: typeof getComputedStyle;
			}
		).getComputedStyle = getComputedStyle;

		applyTransparency(doc, settings);

		expect(getComputedStyle).toHaveBeenCalledTimes(1);
		expect(vars.get("--background-transparent")).toBe("rgba(9, 9, 9, 0.1)");
	});

	it("defaultView が取れないときは、グローバルの getComputedStyle にフォールバックする", () => {
		(doc as { defaultView: Window | null }).defaultView = null;
		vi.stubGlobal("getComputedStyle", () => ({
			backgroundColor: "rgb(7, 7, 7)",
		}));

		applyTransparency(doc, settings);

		expect(vars.get("--background-transparent")).toBe("rgba(7, 7, 7, 0.1)");
		vi.unstubAllGlobals();
	});

	it("rgba() 形式の背景色からも rgb 成分だけを取り出す", () => {
		stubColor("rgba(10, 20, 30, 0.5)");

		applyTransparency(doc, settings);

		expect(vars.get("--background-transparent")).toBe("rgba(10, 20, 30, 0.1)");
	});

	it("背景色を解釈できないときは既定色 30, 30, 30 を使う", () => {
		stubColor("");

		applyTransparency(doc, settings);

		expect(vars.get("--background-transparent")).toBe(
			"rgba(30, 30, 30, 0.1)",
		);
	});

	it("背景色が透明（アルファ 0）のときは黒ではなく既定色 30, 30, 30 を使う", () => {
		stubColor("rgba(0, 0, 0, 0)");

		applyTransparency(doc, settings);

		expect(vars.get("--background-transparent")).toBe(
			"rgba(30, 30, 30, 0.1)",
		);
	});

	it("アルファが 0 でなければ（0.01 など）透明扱いにせず、取得した色をそのまま使う", () => {
		stubColor("rgba(0, 0, 0, 0.01)");

		applyTransparency(doc, settings);

		expect(vars.get("--background-transparent")).toBe("rgba(0, 0, 0, 0.1)");
	});

	it("色取得用の一時要素に、非表示と --background-primary の背景色を直接指定する", () => {
		applyTransparency(doc, settings);

		expect(probeStyles).toEqual({
			display: "none",
			backgroundColor: "var(--background-primary)",
		});
	});

	it("解除すると有効フラグと3つの CSS 変数がすべて消える", () => {
		applyTransparency(doc, settings);

		removeTransparency(doc);

		expect(isTransparencyActive(doc)).toBe(false);
		for (const name of TRANSPARENCY_VARS) {
			expect(vars.has(name)).toBe(false);
		}
	});

	it("適用していない状態で解除しても例外にならない", () => {
		expect(() => removeTransparency(doc)).not.toThrow();
		expect(isTransparencyActive(doc)).toBe(false);
	});

	// 閉じかけのウィンドウでは body が取れないことがある
	it("body が取れない document では、適用・解除・確認のどれも例外にならない", () => {
		const closingDoc = { body: null } as unknown as Document;

		expect(isTransparencyActive(closingDoc)).toBe(false);
		expect(() => applyTransparency(closingDoc, settings)).not.toThrow();
		expect(() => removeTransparency(closingDoc)).not.toThrow();
	});
});
