import type { BackgroundSlideshowSettings } from "./settings";

// 効果の設定と削除で同じ名前を使うため、変数名はここにまとめる
export const IMAGE_EFFECT_VARS = [
	"--background-slideshow-blur",
	"--background-slideshow-brightness",
	"--background-slideshow-scale",
] as const;

// ぼかしの端の透けを隠すための拡大率。
// blur のにじみは画像の端からおよそ blur px 分まで広がるため、
// どの向きでも端が画面外に出るよう、ぼかし量に比例して拡大する
const SCALE_PER_BLUR_PX = 0.005;

// 画像効果の変数は画像を表示する document ごとに設定する。
// ポップアウトウィンドウにはそれぞれの document の body に付ける必要がある
export function applyImageEffects(
	doc: Document,
	settings: BackgroundSlideshowSettings,
): void {
	const [blurVar, brightnessVar, scaleVar] = IMAGE_EFFECT_VARS;
	const scale =
		settings.imageBlur > 0 ? 1 + settings.imageBlur * SCALE_PER_BLUR_PX : 1;
	doc.body.style.setProperty(blurVar, `${settings.imageBlur}px`);
	doc.body.style.setProperty(
		brightnessVar,
		`${settings.imageBrightness}`,
	);
	doc.body.style.setProperty(scaleVar, `${scale}`);
}

export function removeImageEffects(doc: Document): void {
	for (const name of IMAGE_EFFECT_VARS) {
		doc.body.style.removeProperty(name);
	}
}
