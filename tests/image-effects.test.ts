import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../src/settings";
import {
	applyImageEffects,
	IMAGE_EFFECT_VARS,
	removeImageEffects,
} from "../src/image-effects";

describe("image-effects", () => {
	let vars: Map<string, string>;
	// 適用先の document。body の style への書き込みだけを記録する
	let doc: Document;

	beforeEach(() => {
		vars = new Map();
		doc = {
			body: {
				style: {
					setProperty: (n: string, v: string) => vars.set(n, v),
					removeProperty: (n: string) => vars.delete(n),
				},
			},
		} as unknown as Document;
	});

	it("既定値はぼかしなし・明るさそのまま（既存の見た目と同じ）", () => {
		expect(DEFAULT_SETTINGS.imageBlur).toBe(0);
		expect(DEFAULT_SETTINGS.imageBrightness).toBe(1);
	});

	it("ぼかし・明るさ・拡大率を3つの CSS 変数に設定する", () => {
		applyImageEffects(doc, {
			...DEFAULT_SETTINGS,
			imageBlur: 10,
			imageBrightness: 0.5,
		});

		expect(vars.get("--background-slideshow-blur")).toBe("10px");
		expect(vars.get("--background-slideshow-brightness")).toBe("0.5");
		expect(vars.get("--background-slideshow-scale")).toBe("1.05");
	});

	it("ぼかしが 0 なら拡大率は 1 のまま（画像を拡大しない）", () => {
		applyImageEffects(doc, { ...DEFAULT_SETTINGS, imageBlur: 0 });

		expect(vars.get("--background-slideshow-blur")).toBe("0px");
		expect(vars.get("--background-slideshow-scale")).toBe("1");
	});

	it("ぼかしを使うときだけ、端の透けを隠すため画像を 1 より大きく拡大する", () => {
		applyImageEffects(doc, { ...DEFAULT_SETTINGS, imageBlur: 20 });

		const scale = Number(vars.get("--background-slideshow-scale"));
		expect(scale).toBeGreaterThan(1);
	});

	it("解除すると3つの CSS 変数がすべて消える", () => {
		applyImageEffects(doc, { ...DEFAULT_SETTINGS, imageBlur: 10 });

		removeImageEffects(doc);

		for (const name of IMAGE_EFFECT_VARS) {
			expect(vars.has(name)).toBe(false);
		}
	});

	it("適用していない状態で解除しても例外にならない", () => {
		expect(() => removeImageEffects(doc)).not.toThrow();
	});
});
