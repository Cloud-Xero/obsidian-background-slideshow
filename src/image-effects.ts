import type { BackgroundSlideshowSettings } from "./settings";

// 効果の設定と削除で同じ名前を使うため、変数名はここにまとめる
export const IMAGE_EFFECT_VARS = [
	"--background-slideshow-blur",
	"--background-slideshow-brightness",
] as const;

export function applyImageEffects(
	settings: BackgroundSlideshowSettings,
): void {
	const [blurVar, brightnessVar] = IMAGE_EFFECT_VARS;
	document.body.style.setProperty(blurVar, `${settings.imageBlur}px`);
	document.body.style.setProperty(
		brightnessVar,
		`${settings.imageBrightness}`,
	);
}

export function removeImageEffects(): void {
	for (const name of IMAGE_EFFECT_VARS) {
		document.body.style.removeProperty(name);
	}
}
