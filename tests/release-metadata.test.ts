import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const readJson = <T>(path: string): T =>
	JSON.parse(
		readFileSync(new URL(`../${path}`, import.meta.url), "utf8"),
	) as T;

const manifest = readJson<{ version: string; minAppVersion: string }>(
	"manifest.json",
);
const pkg = readJson<{ version: string; license: string }>("package.json");
const lock = readJson<{
	version: string;
	packages: Record<string, { version?: string; license?: string }>;
}>("package-lock.json");
const versions = readJson<Record<string, string>>("versions.json");

const read = (path: string) =>
	readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

describe("リリースメタデータの整合性", () => {
	it("version が SemVer (x.y.z) 形式である", () => {
		expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
	});

	it("manifest.json と package.json の version が一致する", () => {
		expect(manifest.version).toBe(pkg.version);
	});

	it("package-lock.json の version（ルートとルートパッケージ）が package.json と一致する", () => {
		expect(lock.version).toBe(pkg.version);
		expect(lock.packages[""]?.version).toBe(pkg.version);
	});

	it("versions.json に現在の version が登録され、値が manifest の minAppVersion と一致する", () => {
		expect(versions[manifest.version]).toBe(manifest.minAppVersion);
	});

	it("versions.json の全エントリが x.y.z 形式のキーを持つ", () => {
		for (const key of Object.keys(versions)) {
			expect(key).toMatch(/^\d+\.\d+\.\d+$/);
		}
	});
});

describe("ライセンス表記の整合性", () => {
	it("package.json の license が SPDX 識別子 0BSD である", () => {
		expect(pkg.license).toBe("0BSD");
	});

	it("package-lock.json のルートパッケージの license が 0BSD である", () => {
		expect(lock.packages[""]?.license).toBe("0BSD");
	});

	it("README の License セクションが 0BSD 表記で LICENSE にリンクしている", () => {
		const licenseSection = read("README.md").match(
			/## License\s*\n+([^#]+)/,
		)?.[1];
		expect(licenseSection).toBeTruthy();
		expect(licenseSection).toContain("[0BSD](LICENSE)");
		expect(licenseSection).not.toMatch(/\bMIT\b.*\(LICENSE\)/);
	});

	it("LICENSE が 0BSD の条文を含む", () => {
		const license = read("LICENSE");
		expect(license).toContain(
			"Permission to use, copy, modify, and/or distribute this software",
		);
		expect(license).toContain('THE SOFTWARE IS PROVIDED "AS IS"');
	});

	it("LICENSE の著作権者に Dynalist Inc. と Cloud-Xero の両方が記載されている", () => {
		const license = read("LICENSE");
		expect(license).toContain("Copyright (C) 2020-2025 by Dynalist Inc.");
		expect(license).toContain("Copyright (C) 2026 by Cloud-Xero");
	});
});
