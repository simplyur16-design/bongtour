import { describe, expect, it } from "vitest";
import {
  esimCountryPickerBackAction,
  shouldRedirectRecommendToLandingPicker,
  shouldRedirectRecommendToLandingPickerNow,
  shouldShowRecommendQueryBootShell,
} from "@/lib/bongsim/recommend/country-picker-landing";
import { bongsimCountryPickerHref, ESIM_COUNTRY_PICKER_HASH } from "@/lib/bongsim/constants";

// REGRESSION-FREEZE[bongsim-esim-hero-country-picker-landing]: 히어로→랜딩 피커 — manifest

describe("country-picker-landing", () => {
  it("finder href is landing hash, not /recommend Step1", () => {
    expect(bongsimCountryPickerHref()).toBe(`/travel/esim#${ESIM_COUNTRY_PICKER_HASH}`);
    expect(bongsimCountryPickerHref()).not.toContain("/recommend");
  });

  it("bare /recommend without country redirects to landing picker", () => {
    expect(
      shouldRedirectRecommendToLandingPicker({ fromCheckout: false, countryCode: null }),
    ).toBe(true);
  });

  it("keeps product page when ?country= or checkout restore", () => {
    expect(
      shouldRedirectRecommendToLandingPicker({ fromCheckout: false, countryCode: "jp" }),
    ).toBe(false);
    expect(
      shouldRedirectRecommendToLandingPicker({ fromCheckout: true, countryCode: null }),
    ).toBe(false);
  });

  it("does not redirect until the client has read the query (direct ?country= load)", () => {
    expect(
      shouldRedirectRecommendToLandingPickerNow({
        clientReady: false,
        fromCheckout: false,
        countryCode: null,
        viewStep: 1,
      }),
    ).toBe(false);
    expect(
      shouldRedirectRecommendToLandingPickerNow({
        clientReady: true,
        fromCheckout: false,
        countryCode: "jp",
        viewStep: 1,
      }),
    ).toBe(false);
    expect(
      shouldRedirectRecommendToLandingPickerNow({
        clientReady: true,
        fromCheckout: false,
        countryCode: null,
        viewStep: 1,
      }),
    ).toBe(true);
    expect(
      shouldRedirectRecommendToLandingPickerNow({
        clientReady: true,
        fromCheckout: false,
        countryCode: null,
        viewStep: 2,
      }),
    ).toBe(false);
  });

  it("shows boot shell only while the query is unread, not on client nav with ?country=", () => {
    expect(
      shouldShowRecommendQueryBootShell({
        clientReady: false,
        countryCode: null,
        fromCheckout: false,
        funnelHydrated: true,
      }),
    ).toBe(true);
    expect(
      shouldShowRecommendQueryBootShell({
        clientReady: false,
        countryCode: "jp",
        fromCheckout: false,
        funnelHydrated: true,
      }),
    ).toBe(false);
    expect(
      shouldShowRecommendQueryBootShell({
        clientReady: true,
        countryCode: null,
        fromCheckout: false,
        funnelHydrated: true,
      }),
    ).toBe(false);
    expect(
      shouldShowRecommendQueryBootShell({
        clientReady: false,
        countryCode: null,
        fromCheckout: true,
        funnelHydrated: false,
      }),
    ).toBe(true);
    expect(
      shouldShowRecommendQueryBootShell({
        clientReady: true,
        countryCode: null,
        fromCheckout: true,
        funnelHydrated: true,
      }),
    ).toBe(false);
  });

  it("in-app back uses history when referrer is eSIM landing", () => {
    expect(
      esimCountryPickerBackAction({
        referrer: "https://bongtour.com/travel/esim#esim-countries",
        currentOrigin: "https://bongtour.com",
      }),
    ).toBe("history-back");
    expect(
      esimCountryPickerBackAction({
        referrer: "https://bongtour.com/travel/esim/recommend?country=jp",
        currentOrigin: "https://bongtour.com",
      }),
    ).toBe("assign-picker");
  });
});
