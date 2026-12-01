import type { BackgroundSlideshowSettings } from "./settings";

// 効果の設定と削除で同じ名前を使うため、変数名はここにまとめる
export const IMAGE_EFFECT_VARS = [
	"--background-slideshow-blur",
	"--background-slideshow-brightness",
] as const;

// 画像効果の変数は画像を表示する document ごとに設定する。
// ポップアウトウィンドウにはそれぞれの document の body に付ける必要がある
export function applyImageEffects(
	doc: Document,
	settings: BackgroundSlideshowSettings,
): void {
	const [blurVar, brightnessVar] = IMAGE_EFFECT_VARS;
	doc.body.style.setProperty(blurVar, `${settings.imageBlur}px`);
	doc.body.style.setProperty(
		brightnessVar,
		`${settings.imageBrightness}`,
	);
}

export function removeImageEffects(doc: Document): void {
	for (const name of IMAGE_EFFECT_VARS) {
		doc.body.style.removeProperty(name);
	}
}
