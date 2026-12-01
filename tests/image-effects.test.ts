import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../src/settings";
import {
	applyImageEffects,
	IMAGE_EFFECT_VARS,
	removeImageEffects,
} from "../src/image-effects";

describe("image-effects", () => {
	let vars: Map<string, string>;

	beforeEach(() => {
		vars = new Map();
		vi.stubGlobal("document", {
			body: {
				style: {
					setProperty: (n: string, v: string) => vars.set(n, v),
					removeProperty: (n: string) => vars.delete(n),
				},
			},
		});
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("既定値はぼかしなし・明るさそのまま（既存の見た目と同じ）", () => {
		expect(DEFAULT_SETTINGS.imageBlur).toBe(0);
		expect(DEFAULT_SETTINGS.imageBrightness).toBe(1);
	});

	it("ぼかし・明るさを2つの CSS 変数に設定する", () => {
		applyImageEffects({
			...DEFAULT_SETTINGS,
			imageBlur: 10,
			imageBrightness: 0.5,
		});

		expect(vars.get("--background-slideshow-blur")).toBe("10px");
		expect(vars.get("--background-slideshow-brightness")).toBe("0.5");
	});

	it("端の透けを隠す張り出しは styles.css 側の指定なので、JS からは変数を出さない", () => {
		applyImageEffects({ ...DEFAULT_SETTINGS, imageBlur: 20 });

		expect(vars.get("--background-slideshow-scale")).toBeUndefined();
	});

	it("解除すると2つの CSS 変数がすべて消える", () => {
		applyImageEffects({ ...DEFAULT_SETTINGS, imageBlur: 10 });

		removeImageEffects();

		for (const name of IMAGE_EFFECT_VARS) {
			expect(vars.has(name)).toBe(false);
		}
	});

	it("適用していない状態で解除しても例外にならない", () => {
		expect(() => removeImageEffects()).not.toThrow();
	});
});
