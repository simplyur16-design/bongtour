import { describe, expect, it } from "vitest";
import {
  regionPackIncludedCountriesToggleLabel,
  regionPackIncludedCountryCount,
} from "@/lib/bongsim/recommend/region-pack-mobile-coverage";

describe("regionPackIncludedCountryCount", () => {
  it("uses the N개국 number in the plan name (유럽 42개국, not the 33-country advisory list)", () => {
    expect(regionPackIncludedCountryCount({ planName: "유럽 42개국", listedCount: 33 })).toBe(42);
    expect(regionPackIncludedCountryCount({ planName: "동남아 3개국", listedCount: 3 })).toBe(3);
    expect(regionPackIncludedCountryCount({ planName: "글로벌 151개국" })).toBe(151);
  });

  it("falls back to the listed count when the plan name has no N개국", () => {
    expect(regionPackIncludedCountryCount({ planName: "미국/캐나다", listedCount: 2 })).toBe(2);
    expect(regionPackIncludedCountryCount({ planName: "미국/캐나다" })).toBeNull();
  });
});

describe("regionPackIncludedCountriesToggleLabel", () => {
  it("builds the mobile toggle copy", () => {
    expect(
      regionPackIncludedCountriesToggleLabel({ planName: "유럽 42개국", listedCount: 33, open: false }),
    ).toBe("포함 국가 보기");
    expect(
      regionPackIncludedCountriesToggleLabel({ planName: "유럽 42개국", listedCount: 33, open: true }),
    ).toBe("포함 국가 접기");
    expect(
      regionPackIncludedCountriesToggleLabel({ planName: "동남아 3개국", listedCount: 3, open: false }),
    ).toBe("포함 3개국 보기");
    expect(
      regionPackIncludedCountriesToggleLabel({ planName: "미국/캐나다", open: false }),
    ).toBe("포함 국가 보기");
  });
});
