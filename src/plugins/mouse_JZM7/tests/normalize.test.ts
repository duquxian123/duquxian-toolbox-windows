import { describe, expect, it } from "vitest";
import { normalizeState } from "../main/normalize";
import { createDefaultState } from "../shared/protocol";

describe("JZM7 profile normalization", () => {
  it("fills missing profiles without duplicating a retained profile", () => {
    const profile = createDefaultState().profiles[1];
    const normalized = normalizeState({
      version: 1,
      activeProfileId: "2",
      legacyImported: true,
      profiles: [{ ...profile, name: "保留配置" }],
    });

    expect(normalized?.profiles.map((item) => item.id)).toEqual([
      "1",
      "2",
      "3",
    ]);
    expect(normalized?.profiles[1].name).toBe("保留配置");
    expect(normalized?.activeProfileId).toBe("2");
  });

  it("remaps extra legacy profiles to unique target slots", () => {
    const defaults = createDefaultState();
    const normalized = normalizeState({
      ...defaults,
      activeProfileId: "0",
      profiles: [
        { ...defaults.profiles[0], id: "0", name: "旧一" },
        { ...defaults.profiles[1], id: "1", name: "旧二" },
        { ...defaults.profiles[2], id: "2", name: "旧三" },
        { ...defaults.profiles[0], id: "3", name: "旧四" },
      ],
    });

    expect(normalized?.profiles.map((profile) => profile.id)).toEqual([
      "1",
      "2",
      "3",
    ]);
    expect(new Set(normalized?.profiles.map((profile) => profile.id)).size).toBe(
      3,
    );
    expect(normalized?.activeProfileId).toBe("1");
  });

  it("keeps the active profile mapped by ID when source order differs", () => {
    const defaults = createDefaultState();
    const normalized = normalizeState({
      ...defaults,
      activeProfileId: "1",
      profiles: [
        { ...defaults.profiles[1], name: "第二" },
        { ...defaults.profiles[0], name: "第一" },
      ],
    });

    expect(normalized?.activeProfileId).toBe("1");
    expect(normalized?.profiles[0].name).toBe("第一");
    expect(normalized?.profiles[1].name).toBe("第二");
  });
});
