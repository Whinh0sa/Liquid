import { Feather } from "@expo/vector-icons";
import { customFetch } from "@workspace/api-client-react";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useColors } from "@/hooks/useColors";
import { getPlainErrorMessage } from "@/lib/errors";

export type ListingPlatform = "eBay" | "Swappa" | "Marketplace";

interface PlatformRecommendation {
  platform: ListingPlatform;
  suggestedPrice: number;
  netPayout: number;
}

interface ExitListing {
  title: string;
  platformRecommendations: PlatformRecommendation[];
  description: string;
  bulletPoints: string[];
}

interface ExitListingResponse {
  assetId: string;
  source: "meta-model" | "mock";
  listing: ExitListing;
}

interface ExitListingModalProps {
  visible: boolean;
  onClose: () => void;
  assetId: string;
  assetModel: string;
}

function fmtDollars(value: number) {
  const isWhole = Number.isInteger(value);
  return `$${value.toLocaleString("en-US", {
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatCopyableListing(listing: ExitListing, platform: ListingPlatform): string {
  const rec = listing.platformRecommendations.find((r) => r.platform === platform);
  const priceLine = rec
    ? `Suggested Price (${platform}): ${fmtDollars(rec.suggestedPrice)} (Est. net payout: ${fmtDollars(rec.netPayout)})`
    : "";
  const bullets = listing.bulletPoints.map((b) => `• ${b}`).join("\n");
  return [listing.title, priceLine, "", listing.description, "", bullets]
    .filter((line, idx, arr) => !(line === "" && arr[idx - 1] === ""))
    .join("\n")
    .trim();
}

export function ExitListingModal({
  visible,
  onClose,
  assetId,
  assetModel,
}: ExitListingModalProps) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ExitListingResponse | null>(null);
  const [activePlatform, setActivePlatform] = useState<ListingPlatform>("eBay");
  const [copied, setCopied] = useState(false);

  const generateListing = useCallback(async () => {
    setLoading(true);
    setError(null);
    setCopied(false);
    try {
      const res = await customFetch<ExitListingResponse>(
        `/api/ai/generate-listing/${assetId}`,
        { method: "POST" },
      );
      setResult(res);
      const firstPlatform = res.listing.platformRecommendations[0]?.platform;
      if (firstPlatform) {
        setActivePlatform(firstPlatform);
      }
    } catch (err) {
      const message = getPlainErrorMessage(
        err,
        "Could not generate an exit listing right now. Please try again.",
      );
      setError(message);
    } finally {
      setLoading(false);
    }
  }, [assetId]);

  useEffect(() => {
    if (visible && !result && !loading) {
      void generateListing();
    }
    if (!visible) {
      setCopied(false);
      setError(null);
    }
  }, [visible, result, loading, generateListing]);

  const activeRec = useMemo(
    () =>
      result?.listing.platformRecommendations.find(
        (r) => r.platform === activePlatform,
      ) ?? result?.listing.platformRecommendations[0],
    [result, activePlatform],
  );

  const copyableText = useMemo(() => {
    if (!result) return "";
    return formatCopyableListing(result.listing, activePlatform);
  }, [result, activePlatform]);

  async function handleCopyOrShare() {
    if (!copyableText) return;

    if (
      Platform.OS === "web" &&
      typeof navigator !== "undefined" &&
      navigator.clipboard?.writeText
    ) {
      try {
        await navigator.clipboard.writeText(copyableText);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
        return;
      } catch {
        // Fall through to Share / selectable text notice
      }
    }

    try {
      await Share.share({
        title: result?.listing.title ?? assetModel,
        message: copyableText,
      });
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      Alert.alert(
        "Copy Listing",
        "Long-press the listing text box below to select and copy it.",
      );
    }
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View
        style={[
          styles.container,
          {
            backgroundColor: colors.background,
            paddingTop: Platform.OS === "ios" ? 16 : Math.max(insets.top, 16),
            paddingBottom: Math.max(insets.bottom, 16),
          },
        ]}
      >
        <View style={[styles.header, { borderBottomColor: colors.border }]}>
          <View style={styles.headerLeft}>
            <Text style={[styles.eyebrow, { color: colors.primary }]}>
              EXIT LISTING DRAFT
            </Text>
            <Text style={[styles.title, { color: colors.foreground }]} numberOfLines={1}>
              {assetModel}
            </Text>
          </View>
          <TouchableOpacity
            style={[styles.closeBtn, { backgroundColor: colors.card }]}
            onPress={onClose}
            accessibilityLabel="Close exit listing modal"
          >
            <Feather name="x" size={18} color={colors.foreground} />
          </TouchableOpacity>
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {loading && (
            <View style={styles.centeredState}>
              <ActivityIndicator size="large" color={colors.primary} />
              <Text style={[styles.stateText, { color: colors.mutedForeground }]}>
                Drafting resale listing and payout estimates…
              </Text>
            </View>
          )}

          {!loading && error && (
            <View
              style={[
                styles.errorCard,
                {
                  backgroundColor: "#FEF2F2",
                  borderColor: colors.destructive + "40",
                  borderRadius: colors.radius,
                },
              ]}
            >
              <Feather name="alert-circle" size={22} color={colors.destructive} />
              <Text style={[styles.errorTitle, { color: colors.destructive }]}>
                Could not generate listing
              </Text>
              <Text style={[styles.errorBody, { color: colors.foreground }]}>
                {error}
              </Text>
              <TouchableOpacity
                style={[
                  styles.retryBtn,
                  { backgroundColor: colors.primary, borderRadius: colors.radius },
                ]}
                onPress={generateListing}
              >
                <Text style={[styles.retryBtnText, { color: colors.primaryForeground }]}>
                  Retry
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {!loading && result && (
            <>
              <View style={styles.platformTabs}>
                {result.listing.platformRecommendations.map((rec) => {
                  const selected = rec.platform === activePlatform;
                  return (
                    <TouchableOpacity
                      key={rec.platform}
                      style={[
                        styles.platformTab,
                        {
                          backgroundColor: selected ? colors.primary : colors.card,
                          borderColor: selected ? colors.primary : colors.border,
                          borderRadius: colors.radius,
                        },
                      ]}
                      onPress={() => setActivePlatform(rec.platform)}
                    >
                      <Text
                        style={[
                          styles.platformTabText,
                          {
                            color: selected
                              ? colors.primaryForeground
                              : colors.foreground,
                          },
                        ]}
                      >
                        {rec.platform}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {activeRec && (
                <View
                  style={[
                    styles.payoutCard,
                    {
                      backgroundColor: colors.card,
                      borderColor: colors.border,
                      borderRadius: colors.radius,
                    },
                  ]}
                >
                  <View style={styles.payoutCol}>
                    <Text style={[styles.payoutLabel, { color: colors.mutedForeground }]}>
                      Suggested List Price
                    </Text>
                    <Text style={[styles.payoutValue, { color: colors.foreground }]}>
                      {fmtDollars(activeRec.suggestedPrice)}
                    </Text>
                  </View>
                  <View style={styles.payoutCol}>
                    <Text style={[styles.payoutLabel, { color: colors.mutedForeground }]}>
                      Estimated Net Payout
                    </Text>
                    <Text style={[styles.payoutValue, { color: colors.success }]}>
                      {fmtDollars(activeRec.netPayout)}
                    </Text>
                  </View>
                </View>
              )}

              <View
                style={[
                  styles.sectionBox,
                  {
                    backgroundColor: colors.background,
                    borderColor: colors.border,
                    borderRadius: colors.radius,
                  },
                ]}
              >
                <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>
                  TITLE
                </Text>
                <Text
                  selectable
                  style={[styles.listingTitle, { color: colors.foreground }]}
                >
                  {result.listing.title}
                </Text>
              </View>

              <View
                style={[
                  styles.sectionBox,
                  {
                    backgroundColor: colors.background,
                    borderColor: colors.border,
                    borderRadius: colors.radius,
                  },
                ]}
              >
                <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>
                  DESCRIPTION
                </Text>
                <Text
                  selectable
                  style={[styles.listingDescription, { color: colors.foreground }]}
                >
                  {result.listing.description}
                </Text>
              </View>

              {result.listing.bulletPoints.length > 0 && (
                <View
                  style={[
                    styles.sectionBox,
                    {
                      backgroundColor: colors.background,
                      borderColor: colors.border,
                      borderRadius: colors.radius,
                    },
                  ]}
                >
                  <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>
                    HIGHLIGHTS
                  </Text>
                  {result.listing.bulletPoints.map((point, idx) => (
                    <View key={idx} style={styles.bulletRow}>
                      <Feather name="check" size={14} color={colors.success} />
                      <Text
                        selectable
                        style={[styles.bulletText, { color: colors.foreground }]}
                      >
                        {point}
                      </Text>
                    </View>
                  ))}
                </View>
              )}

              <View
                style={[
                  styles.sectionBox,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                    borderRadius: colors.radius,
                  },
                ]}
              >
                <Text style={[styles.sectionLabel, { color: colors.mutedForeground }]}>
                  COPYABLE LISTING TEXT
                </Text>
                <TextInput
                  style={[styles.copyableBox, { color: colors.foreground }]}
                  value={copyableText}
                  multiline
                  editable={false}
                  selectTextOnFocus
                />
              </View>
            </>
          )}
        </ScrollView>

        {!loading && result && (
          <View style={[styles.footer, { borderTopColor: colors.border }]}>
            <TouchableOpacity
              style={[
                styles.copyBtn,
                { backgroundColor: colors.primary, borderRadius: colors.radius },
              ]}
              onPress={handleCopyOrShare}
              activeOpacity={0.85}
            >
              <Feather
                name={copied ? "check" : Platform.OS === "web" ? "copy" : "share"}
                size={16}
                color={colors.primaryForeground}
              />
              <Text style={[styles.copyBtnText, { color: colors.primaryForeground }]}>
                {copied
                  ? "Copied!"
                  : Platform.OS === "web"
                    ? "Copy Listing Text"
                    : "Share / Copy Listing"}
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 14,
    borderBottomWidth: 1,
    gap: 12,
  },
  headerLeft: { flex: 1, gap: 2 },
  eyebrow: {
    fontSize: 10,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.8,
  },
  title: { fontSize: 17, fontFamily: "Inter_700Bold" },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  scroll: { flex: 1 },
  scrollContent: { padding: 16, gap: 12 },
  centeredState: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 60,
    gap: 12,
  },
  stateText: { fontSize: 14, fontFamily: "Inter_400Regular", textAlign: "center" },
  errorCard: {
    borderWidth: 1,
    padding: 18,
    alignItems: "center",
    gap: 8,
  },
  errorTitle: { fontSize: 15, fontFamily: "Inter_700Bold" },
  errorBody: { fontSize: 13, fontFamily: "Inter_400Regular", textAlign: "center", lineHeight: 19 },
  retryBtn: { paddingHorizontal: 20, paddingVertical: 10, marginTop: 6 },
  retryBtnText: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  platformTabs: { flexDirection: "row", gap: 8 },
  platformTab: {
    flex: 1,
    borderWidth: 1,
    paddingVertical: 9,
    alignItems: "center",
  },
  platformTabText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  payoutCard: {
    flexDirection: "row",
    borderWidth: 1,
    padding: 14,
    gap: 12,
  },
  payoutCol: { flex: 1, gap: 4 },
  payoutLabel: { fontSize: 11, fontFamily: "Inter_500Medium" },
  payoutValue: { fontSize: 20, fontFamily: "Inter_700Bold" },
  sectionBox: { borderWidth: 1, padding: 14, gap: 8 },
  sectionLabel: {
    fontSize: 10,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.6,
  },
  listingTitle: { fontSize: 15, fontFamily: "Inter_600SemiBold", lineHeight: 21 },
  listingDescription: { fontSize: 14, fontFamily: "Inter_400Regular", lineHeight: 20 },
  bulletRow: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  bulletText: { flex: 1, fontSize: 13, fontFamily: "Inter_400Regular", lineHeight: 19 },
  copyableBox: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    lineHeight: 18,
    minHeight: 100,
    textAlignVertical: "top",
  },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  copyBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
  },
  copyBtnText: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
});
