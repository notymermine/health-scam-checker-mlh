/** Shared palette: warm paper, deep teal, soft mint and coral. */
export const colors = {
  background: "#F7FBFB",
  surface: "#FFFFFF",
  surfaceRaised: "#EDF7FA",
  border: "#DCEBF0",
  text: "#143F4C",
  muted: "#324F5B",
  faint: "#3B5360",
  accent: "#075C58",
  accentText: "#074C43",
  danger: "#D44C55",
  dangerText: "#8F2033",
  dangerTint: "#FFF0F1",
  warning: "#C09B4B",
  warningText: "#634600",
  warningTint: "#F8F1DE",
  success: "#1679BB",
  successText: "#084E7C",
  successTint: "#E8F4FF",
  neutral: "#9AAAA3",
  neutralText: "#3D504B",
  neutralTint: "#EDF1ED",
  info: "#1679BB",
  blue: "#1679BB",
  blueTint: "#E8F4FF",
  tealBright: "#57DFC0",
  pearl: "#F1F8FA",
  coral: "#D77B68",
  gold: "#C09B4B",
  mint: "#E2F9F1",
  deepTeal: "#164D61",
} as const;
export type Tone = "danger" | "warning" | "success" | "neutral";
export const toneColors: Record<
  Tone,
  { border: string; text: string; tint: string }
> = {
  danger: {
    border: colors.danger,
    text: colors.dangerText,
    tint: colors.dangerTint,
  },
  warning: {
    border: colors.warning,
    text: colors.warningText,
    tint: colors.warningTint,
  },
  success: {
    border: colors.success,
    text: colors.successText,
    tint: colors.successTint,
  },
  neutral: {
    border: colors.neutral,
    text: colors.neutralText,
    tint: colors.neutralTint,
  },
};
export const radius = { card: 32, chip: 18, thumb: 20 } as const;

export const typography = { family: "Nunito" } as const;
export const elevation = {
  shadowColor: "#38778D",
  shadowOpacity: 0.09,
  shadowRadius: 24,
  shadowOffset: { width: 0, height: 10 },
  elevation: 3,
} as const;
