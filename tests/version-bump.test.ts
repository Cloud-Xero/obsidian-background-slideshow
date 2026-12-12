import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const script = new URL("../version-bump.mjs", import.meta.url).pathname;

let dir: string;

const writeJson = (name: string, data: unknown) =>
	writeFileSync(join(dir, name), JSON.stringify(data, null, "\t"));
const readJson = (name: string): Record<string, string> =>
	JSON.parse(readFileSync(join(dir, name), "utf8"));

// npm test 経由だと npm_package_version にリポジトリ自身のバージョンが入るため、必ず上書きする
const run = (version: string) =>
	execFileSync("node", [script], {
		cwd: dir,
		encoding: "utf8",
		env: { ...process.env, npm_package_version: version },
	});

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "version-bump-"));
	writeJson("manifest.json", {
		id: "test-plugin",
		version: "1.0.0",
		minAppVersion: "1.13.0",
	});
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("version-bump.mjs", () => {
	it("minAppVersion が既存の値と同じでも新バージョンの行を追加し、既存の行を残す", () => {
		writeJson("versions.json", { "0.9.0": "0.15.0", "1.0.0": "1.13.0" });

		run("9.9.9");

		expect(readJson("versions.json")).toEqual({
			"0.9.0": "0.15.0",
			"1.0.0": "1.13.0",
			"9.9.9": "1.13.0",
		});
	});

	it("manifest.json の version を新バージョンに更新し、minAppVersion は変えない", () => {
		writeJson("versions.json", { "1.0.0": "1.13.0" });

		run("9.9.9");

		const manifest = readJson("manifest.json");
		expect(manifest.version).toBe("9.9.9");
		expect(manifest.minAppVersion).toBe("1.13.0");
	});

	it("新バージョンのキーが別の値ですでにあれば manifest.json の minAppVersion で上書きする", () => {
		writeJson("versions.json", { "1.0.0": "1.13.0", "9.9.9": "0.15.0" });

		run("9.9.9");

		expect(readJson("versions.json")).toEqual({
			"1.0.0": "1.13.0",
			"9.9.9": "1.13.0",
		});
	});
});
