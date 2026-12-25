import { SpatialBackground } from "./SpatialBackground";
import { useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import {
  Image,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { ReviewAlerts } from "./ReviewSummary";
import { educationFor } from "../lib/education";
import {
  checksConnected,
  dashboardCards,
  displayClaim,
  importLabel,
  ocrLabel,
  productLabel,
  researchLine,
} from "../lib/present";
import type { CheckId, VeriHealthScan } from "../lib/types";
import { colors, radius, elevation, typography } from "../theme";
import { Reveal } from "./Motion";
import { CheckCard } from "./CheckCard";
import { TrustOverview } from "./TrustOverview";
import { EvidenceMetrics } from "./EvidenceMetrics";
import { BottomNav } from "./BottomNav";
import { AppHeader, Button, SampleBanner } from "./ui";

export interface DashboardProps {
  scan: VeriHealthScan;
  imageUri: string;
  onBack: () => void;
  onOpenCheck: (id: CheckId) => void;
  onOpenLink: (url: string) => void;
  onSave?: () => void;
  saved?: boolean;
  onFullReport?: () => void;
}

export function Dashboard({
  scan,
  imageUri,
  onBack,
  onOpenCheck,
  onOpenLink,
  onSave,
  saved,
  onFullReport,
}: DashboardProps) {
  const [shareError, setShareError] = useState(false);
  const cards = dashboardCards(scan);
  const links = educationFor(scan);
  return (
    <View style={styles.screen}>
      <SpatialBackground />
      <AppHeader onBack={onBack} />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.intro}>
          <Text style={styles.kicker}>YOUR VERIHEALTH REPORT</Text>
          <Text style={styles.pageTitle}>A clearer picture.</Text>
          <Text style={styles.pageNote}>
            Understand the evidence. Decide what to ask next.
          </Text>
        </View>
        {scan.processing.mock ? (
          <SampleBanner text="Sample data · scan engines not connected" />
        ) : (
          !checksConnected(scan) && (
            <SampleBanner
              tone="info"
              text={`Read by ${ocrLabel(scan.processing.ocr)} · checks not connected yet`}
            />
          )
        )}
        <Reveal>
          <ImportHeader scan={scan} imageUri={imageUri} />
        </Reveal>
        <ReviewAlerts scan={scan} />
        <Reveal delay={100}>
          <TrustOverview scan={scan} />
        </Reveal>
        <Reveal delay={160}>
          <EvidenceMetrics scan={scan} />
        </Reveal>
        <Text style={styles.sectionHeading}>What we found</Text>
        {cards.map((card, index) => (
          <Reveal key={card.id} delay={100 + index * 100}>
            <CheckCard card={card} onPress={() => onOpenCheck(card.id)} />
          </Reveal>
        ))}
        {shareError && (
          <SampleBanner text="Couldn’t open sharing on this device. You can still read the full report here." />
        )}
        <View style={styles.actions}>
          <Button
            label="Read Full Report"
            icon="document-text-outline"
            onPress={onFullReport ?? (() => onOpenCheck("fda"))}
          />
          <View style={styles.actionRow}>
            <View style={{ flexGrow: 1, flexBasis: 240 }}>
              <Button
                label="Share with Doctor"
                icon="share-outline"
                variant="secondary"
                onPress={() => {
                  const message = [
                    `VeriHealth report${scan.processing.mock ? " (Sample data)" : ""}`,
                    productLabel(scan).name ?? "Product not identified",
                    ...cards.map(
                      (c) => `${c.name}: ${c.title}. ${c.description}`,
                    ),
                    ...cards.flatMap(
                      (c) =>
                        c.finding?.evidence
                          .map((e) => e.sourceUrl)
                          .filter(Boolean) ?? [],
                    ),
                    "For discussion with your healthcare professional. Not medical advice.",
                  ].join("\n\n");
                  setShareError(false);
                  void Share.share({ message }).catch(() =>
                    setShareError(true),
                  );
                }}
              />
            </View>
            {onSave && (
              <View style={{ flexGrow: 1, flexBasis: 240 }}>
                <Button
                  label={saved ? "Saved to Library" : "Save to Library"}
                  icon={saved ? "checkmark-outline" : "bookmark-outline"}
                  variant="secondary"
                  onPress={onSave}
                  disabled={saved}
                />
              </View>
            )}
          </View>
        </View>
        <Reveal delay={420}>
          <Educate links={links} onOpenLink={onOpenLink} />
        </Reveal>
        <Text style={styles.footer}>
          VeriHealth checks public records. It isn’t medical advice.
        </Text>
      </ScrollView>
      <BottomNav active="scan" />
    </View>
  );
}

function ImportHeader({
  scan,
  imageUri,
}: {
  scan: VeriHealthScan;
  imageUri: string;
}) {
  const product = productLabel(scan);
  const [first, ...rest] = scan.capturedClaims;
  const uncertain = first && scan.claimStatus?.[first.claimId] === "uncertain";
  return (
    <View style={styles.import} testID="import-header">
      {imageUri ? (
        <Image
          source={{ uri: imageUri }}
          style={styles.thumb}
          accessibilityLabel="Imported image"
          resizeMode="cover"
        />
      ) : (
        <View
          style={[
            styles.thumb,
            { alignItems: "center", justifyContent: "center" },
          ]}
        >
          <Ionicons
            name="document-text-outline"
            size={27}
            color={colors.accent}
          />
        </View>
      )}
      <View style={styles.importText}>
        <Text style={styles.importLine}>
          <Ionicons name="download" size={15} color={colors.accent} />
          {"  "}
          <Text style={styles.importLabel}>{importLabel(scan)}</Text>
          {product.name ? (
            <Text>
              <Text style={styles.importLabel}> | </Text>
              <Text style={styles.productName}>“{product.name}”</Text>
            </Text>
          ) : null}
        </Text>
        {product.note && <Text style={styles.note}>{product.note}</Text>}
        {researchLine(scan) ? (
          <Text style={styles.claim} numberOfLines={3}>
            {researchLine(scan)}
          </Text>
        ) : first ? (
          <Text style={styles.claim} numberOfLines={3}>
            Claim: “{displayClaim(first.text)}”
            {uncertain ? " (needs review)" : ""}
            {rest.length ? (
              <Text style={styles.note}>{`  +${rest.length} more`}</Text>
            ) : null}
          </Text>
        ) : (
          <Text style={styles.note}>No health claim found in this image.</Text>
        )}
      </View>
    </View>
  );
}

const learningLabels: Record<string, string> = {
  "supplement-fraud": "Understanding supplement labels",
  "study-bias": "Make sense of clinical studies",
  recalls: "Understand recalls & warning letters",
  natural: "Look beyond the “natural” label",
  "health-fraud": "Spot misleading health claims",
};

function Educate({
  links,
  onOpenLink,
}: {
  links: { id: string; title: string; url: string }[];
  onOpenLink: (url: string) => void;
}) {
  const { width, fontScale } = useWindowDimensions();
  return (
    <View style={styles.educate} testID="educate">
      <View style={styles.educateHead}>
        <Ionicons name="information-circle" size={20} color={colors.text} />
        <Text style={styles.educateTitle}>Educate Yourself</Text>
      </View>
      <Text style={styles.pageNote}>
        Build your health-claim literacy, one scan at a time.
      </Text>
      <View style={styles.learningGrid}>
        {links.map((link) => (
          <Pressable
            key={link.id}
            onPress={() => onOpenLink(link.url)}
            accessibilityRole="link"
            accessibilityLabel={link.title}
            style={[
              styles.link,
              (width < 380 || fontScale > 1.2) && { flexBasis: "100%" },
            ]}
          >
            <Ionicons
              name="book-outline"
              size={36}
              color={colors.surface}
              style={styles.linkIcon}
            />
            <Text style={styles.linkText}>
              {learningLabels[link.id] ?? link.title}
            </Text>
            <Ionicons
              name="arrow-forward-circle"
              size={28}
              color={colors.surface}
            />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: {
    paddingHorizontal: 20,
    paddingBottom: 40,
    gap: 24,
    width: "100%",
    maxWidth: 960,
    alignSelf: "center",
  },
  actions: { gap: 12 },
  actionRow: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  sectionHeading: {
    color: colors.text,
    fontFamily: typography.family,
    fontSize: 21,
    fontWeight: "700",
    marginTop: 8,
  },
  intro: { gap: 8, paddingTop: 20, paddingBottom: 8 },
  kicker: {
    color: colors.accent,
    fontFamily: typography.family,
    fontSize: 18,
    letterSpacing: 2,
    fontWeight: "800",
  },
  pageTitle: {
    color: colors.text,
    fontFamily: typography.family,
    fontSize: 32,
    lineHeight: 38,
    letterSpacing: -1,
    fontWeight: "700",
  },
  pageNote: {
    color: colors.muted,
    fontFamily: typography.family,
    fontSize: 18,
    lineHeight: 28,
  },
  import: {
    flexDirection: "row",
    gap: 12,
    padding: 12,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  thumb: {
    width: 68,
    height: 90,
    borderRadius: radius.thumb,
    backgroundColor: colors.surfaceRaised,
  },
  importText: { flex: 1, gap: 4, justifyContent: "center" },
  importLine: {
    color: colors.text,
    fontFamily: typography.family,
    fontSize: 18,
    lineHeight: 28,
  },
  importLabel: { color: colors.text, fontWeight: "600" },
  productName: { color: colors.text, fontWeight: "700" },
  note: { color: colors.faint, fontFamily: typography.family, fontSize: 18 },
  claim: {
    color: colors.muted,
    fontFamily: typography.family,
    fontSize: 18,
    lineHeight: 28,
    fontStyle: "italic",
  },
  educate: {
    ...elevation,
    gap: 10,
    padding: 28,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    shadowColor: colors.accent,
    shadowOpacity: 0,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 0 },
  },
  educateHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  educateTitle: {
    color: colors.text,
    fontFamily: typography.family,
    fontSize: 18,
    fontWeight: "800",
  },
  learningGrid: { flexDirection: "row", flexWrap: "wrap", gap: 16 },
  link: {
    ...elevation,
    flexGrow: 1,
    flexBasis: "45%",
    alignItems: "flex-start",
    justifyContent: "space-between",
    minHeight: 196,
    borderRadius: 28,
    backgroundColor: colors.blue,
    padding: 24,
    gap: 18,
  },
  linkIcon: { marginTop: 2 },
  linkText: {
    color: colors.surface,
    fontFamily: typography.family,
    fontSize: 22,
    lineHeight: 29,
    fontWeight: "800",
    flex: 1,
  },
  footer: {
    color: colors.faint,
    fontFamily: typography.family,
    fontSize: 18,
    textAlign: "center",
    marginTop: 4,
  },
});
