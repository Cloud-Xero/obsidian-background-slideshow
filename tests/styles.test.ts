import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("styles.css", () => {
	const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");

	it("!important を使わない（テーマや他のプラグインが上書きできるようにする）", () => {
		expect(css).not.toMatch(/!\s*important/i);
	});

	// コメントを除いたルール（セレクタ + 本体）の一覧
	const rules = [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(
		(m) => ({ selector: (m[1] ?? "").trim(), body: m[2] ?? "" }),
	);
	const transparencyRules = rules.filter((r) =>
		/background-color:\s*(transparent|var\(--background-(partially-|tabs-)?transparent\))\s*;/.test(
			r.body,
		),
	);
	const boosted = "body" + ".background-slideshow-active".repeat(3);

	it("背景透明化ルールが5件ある", () => {
		expect(transparencyRules).toHaveLength(5);
	});

	it("背景透明化ルールのセレクタはすべて、クラスを3回重ねて詳細度を上げている", () => {
		for (const { selector } of transparencyRules) {
			for (const part of selector.split(/,\s*(?![^()]*\))/)) {
				expect(part.trim().startsWith(`${boosted} `)).toBe(true);
			}
		}
	});

	it("詳細度を上げた記述は背景透明化ルール以外では使わない", () => {
		const others = rules.filter((r) => !transparencyRules.includes(r));
		for (const { selector } of others) {
			expect(selector).not.toContain(boosted);
		}
	});

	it("背景画像に CSS 変数のぼかし・明るさを適用する", () => {
		const image = rules.find(
			(r) => r.selector === ".background-slideshow-image",
		);
		expect(image).toBeTruthy();
		expect(image!.body).toMatch(
			/filter:\s*blur\(var\(--background-slideshow-blur,\s*0px\)\)/,
		);
		expect(image!.body).toMatch(
			/brightness\(var\(--background-slideshow-brightness,\s*1\)\)/,
		);
	});

	it("ぼかし端補正の拡大率 katman üzerinde; img'nin transform'u zoom animasyonuna ayrıldı", () => {
		const layer = rules.find(
			(r) => r.selector === ".background-slideshow-layer",
		);
		expect(layer).toBeTruthy();
		expect(layer!.body).toMatch(
			/transform:\s*scale\(var\(--background-slideshow-scale,\s*1\)\)/,
		);
		const image = rules.find(
			(r) => r.selector === ".background-slideshow-image",
		);
		expect(image!.body).not.toContain("transform");
	});

	it("slow-zoom: keyframes, is-zooming animasyonu ve süre değişkeni vardır", () => {
		expect(css).toContain("@keyframes background-slideshow-zoom");
		expect(css).toMatch(/to\s*{\s*transform:\s*scale\(1\.08\)/);
		const zooming = rules.find(
			(r) => r.selector === ".background-slideshow-image.is-zooming",
		);
		expect(zooming).toBeTruthy();
		expect(zooming!.body).toMatch(
			/animation:\s*background-slideshow-zoom\s+var\(--background-slideshow-zoom-duration,\s*\d+s\)\s+linear\s+forwards/,
		);
	});

	it("一時停止中 zoom animasyonu da durur (is-paused → animation-play-state)", () => {
		const paused = rules.find(
			(r) =>
				r.selector ===
				".background-slideshow-container.is-paused .background-slideshow-image.is-zooming",
		);
		expect(paused).toBeTruthy();
		expect(paused!.body).toMatch(/animation-play-state:\s*paused/);
	});

	it("OS'ta hareket azaltma açıkken zoom uygulanmaz (prefers-reduced-motion)", () => {
		expect(css).toContain("@media (prefers-reduced-motion: reduce)");
		expect(css).toMatch(
			/prefers-reduced-motion:\s*reduce\)\s*{\s*\.background-slideshow-image\.is-zooming\s*{\s*animation:\s*none/,
		);
	});
});
