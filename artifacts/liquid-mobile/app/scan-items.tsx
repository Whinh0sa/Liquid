import { Feather } from "@expo/vector-icons";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  customFetch,
  getGetPortfolioQueryKey,
} from "@workspace/api-client-react";
import * as Haptics from "expo-haptics";
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useColors } from "@/hooks/useColors";
import { getPlainErrorMessage } from "@/lib/errors";

// Keep payloads safely under the 14 MB limit enforced by POST /api/ai/scan
const MAX_BASE64_LENGTH = 13_000_000;

interface DetectedAsset {
  name: string;
  make?: string;
  model?: string;
  storageCapacity?: string;
  category: "TECH" | "FASHION";
  condition: string;
  estimatedValueDollars: number;
  estimatedValueCents: number;
  depreciationCliffDays: number;
  cliffReason: string;
  urgency: "Low" | "Medium" | "High" | "Critical";
  sellRecommendation: string;
  confidence: number;
}

interface ScanResponse {
  source: "meta-model" | "mock";
  detectedAssets: DetectedAsset[];
  portfolioSummary: {
    totalDetectedValue: number;
    immediateActionCount: number;
    scanNotes: string;
  };
}

interface ImportBatchResponse {
  success: boolean;
  count: number;
}

function fmtDollars(value: number) {
  return `$${value.toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
}

function normalizeMimeType(mime?: string | null): "image/jpeg" | "image/png" | "image/webp" | "image/gif" {
  if (mime === "image/png" || mime === "image/webp" || mime === "image/gif") {
    return mime;
  }
  return "image/jpeg";
}

export default function ScanItemsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const queryClient = useQueryClient();

  const [previewUri, setPreviewUri] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<ScanResponse | null>(null);
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());
  const [lastPayload, setLastPayload] = useState<{
    image: string;
    mimeType: "image/jpeg" | "image/png" | "image/webp" | "image/gif";
  } | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);

  const scanMutation = useMutation({
    mutationFn: (payload: { image: string; mimeType: string }) =>
      customFetch<ScanResponse>("/api/ai/scan", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: (data) => {
      setScanError(null);
      setScanResult(data);
      setSelectedIndices(new Set(data.detectedAssets.map((_, i) => i)));
    },
    onError: (err) => {
      const message = getPlainErrorMessage(
        err,
        "Unable to analyze this photo right now. Please try again.",
      );
      setScanError(message);
    },
  });

  const importMutation = useMutation({
    mutationFn: (assetsToImport: DetectedAsset[]) =>
      customFetch<ImportBatchResponse>("/api/ai/import-batch", {
        method: "POST",
        body: JSON.stringify({
          assets: assetsToImport.map((a) => ({
            name: a.name,
            make: a.make,
            model: a.model,
            storageCapacity: a.storageCapacity,
            category: a.category,
            condition: a.condition,
            estimatedValueDollars: a.estimatedValueDollars,
            estimatedValueCents: a.estimatedValueCents,
            depreciationCliffDays: a.depreciationCliffDays,
            cliffReason: a.cliffReason,
            sellRecommendation: a.sellRecommendation,
          })),
        }),
      }),
    onSuccess: async (res) => {
      await queryClient.invalidateQueries({
        queryKey: getGetPortfolioQueryKey(),
      });
      if (Platform.OS !== "web") {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
      Alert.alert(
        "Items Imported",
        `Added ${res.count} scanned ${res.count === 1 ? "item" : "items"} to your portfolio.`,
        [{ text: "Done", onPress: () => router.back() }],
      );
    },
    onError: (err) => {
      const message = getPlainErrorMessage(
        err,
        "We couldn't import the selected items. Please try again.",
      );
      Alert.alert("Import Failed", message);
    },
  });

  async function processPickerResult(result: ImagePicker.ImagePickerResult) {
    if (result.canceled || !result.assets?.[0]) return;
    const picked = result.assets[0];

    if (!picked.base64) {
      Alert.alert(
        "Image Unavailable",
        "Could not read image data from the selected photo. Please try another photo.",
      );
      return;
    }

    if (picked.base64.length > MAX_BASE64_LENGTH) {
      Alert.alert(
        "Photo Too Large",
        "This image exceeds the 14 MB upload limit even after compression. Please choose a smaller photo.",
      );
      return;
    }

    const mimeType = normalizeMimeType(picked.mimeType);
    const payload = { image: picked.base64, mimeType };

    setPreviewUri(picked.uri);
    setScanResult(null);
    setScanError(null);
    setSelectedIndices(new Set());
    setLastPayload(payload);

    scanMutation.mutate(payload);
  }

  async function handleTakePhoto() {
    if (Platform.OS !== "web") {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(
          "Camera Permission Needed",
          "Enable camera access in your device settings to scan items directly.",
        );
        return;
      }
    }

    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ["images"],
      base64: true,
      quality: 0.45,
      exif: false,
    });
    await processPickerResult(result);
  }

  async function handlePickFromLibrary() {
    if (Platform.OS !== "web") {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(
          "Photo Library Permission Needed",
          "Enable photo library access in your device settings to select a photo.",
        );
        return;
      }
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      base64: true,
      quality: 0.45,
      exif: false,
    });
    await processPickerResult(result);
  }

  function toggleSelection(index: number) {
    setSelectedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }
      return next;
    });
  }

  const selectedAssets = useMemo(() => {
    if (!scanResult) return [];
    return scanResult.detectedAssets.filter((_, idx) => selectedIndices.has(idx));
  }, [scanResult, selectedIndices]);

  function handleImport() {
    if (selectedAssets.length === 0) {
      Alert.alert("Select Items", "Choose at least one detected item to import.");
      return;
    }
    importMutation.mutate(selectedAssets);
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(insets.bottom, 24) + 24 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
          Capture a photo of your desk, shelf, or gear. Liquid detects resaleable items and estimates depreciation cliffs.
        </Text>

        <View style={styles.pickerRow}>
          <TouchableOpacity
            style={[
              styles.pickerBtn,
              { backgroundColor: colors.primary, borderRadius: colors.radius },
            ]}
            onPress={handleTakePhoto}
            disabled={scanMutation.isPending || importMutation.isPending}
            activeOpacity={0.85}
          >
            <Feather name="camera" size={18} color={colors.primaryForeground} />
            <Text style={[styles.pickerBtnText, { color: colors.primaryForeground }]}>
              Take Photo
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.pickerBtn,
              styles.secondaryPickerBtn,
              {
                backgroundColor: colors.secondary,
                borderColor: colors.primary + "35",
                borderRadius: colors.radius,
              },
            ]}
            onPress={handlePickFromLibrary}
            disabled={scanMutation.isPending || importMutation.isPending}
            activeOpacity={0.85}
          >
            <Feather name="image" size={18} color={colors.secondaryForeground} />
            <Text style={[styles.pickerBtnText, { color: colors.secondaryForeground }]}>
              Photo Library
            </Text>
          </TouchableOpacity>
        </View>

        {previewUri && (
          <View
            style={[
              styles.previewWrap,
              { borderColor: colors.border, borderRadius: colors.radius },
            ]}
          >
            <Image
              source={{ uri: previewUri }}
              style={styles.previewImage}
              resizeMode="cover"
            />
          </View>
        )}

        {scanMutation.isPending && (
          <View
            style={[
              styles.statusCard,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                borderRadius: colors.radius,
              },
            ]}
          >
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={[styles.statusTitle, { color: colors.foreground }]}>
              Scanning photo…
            </Text>
            <Text style={[styles.statusSub, { color: colors.mutedForeground }]}>
              Identifying items, market resale values, and upcoming cliffs.
            </Text>
          </View>
        )}

        {scanError && !scanMutation.isPending && (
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
            <Feather name="alert-circle" size={20} color={colors.destructive} />
            <Text style={[styles.errorTitle, { color: colors.destructive }]}>
              Scan Failed
            </Text>
            <Text style={[styles.errorText, { color: colors.foreground }]}>
              {scanError}
            </Text>
            {lastPayload && (
              <TouchableOpacity
                style={[
                  styles.retryBtn,
                  { backgroundColor: colors.primary, borderRadius: colors.radius },
                ]}
                onPress={() => scanMutation.mutate(lastPayload)}
              >
                <Text style={[styles.retryBtnText, { color: colors.primaryForeground }]}>
                  Retry Scan
                </Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {scanResult && !scanMutation.isPending && (
          <View style={styles.resultsSection}>
            <View
              style={[
                styles.summaryCard,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  borderRadius: colors.radius,
                },
              ]}
            >
              <View style={styles.summaryTop}>
                <Text style={[styles.summaryTitle, { color: colors.foreground }]}>
                  {scanResult.detectedAssets.length} Items Detected
                </Text>
                <Text style={[styles.summaryValue, { color: colors.primary }]}>
                  {fmtDollars(scanResult.portfolioSummary.totalDetectedValue)}
                </Text>
              </View>
              <Text style={[styles.summaryNotes, { color: colors.mutedForeground }]}>
                {scanResult.portfolioSummary.scanNotes}
              </Text>
            </View>

            {scanResult.detectedAssets.length === 0 ? (
              <View style={styles.emptyDetected}>
                <Feather name="search" size={28} color={colors.mutedForeground} />
                <Text style={[styles.emptyDetectedText, { color: colors.mutedForeground }]}>
                  No resaleable items were detected. Try another photo with clearer lighting.
                </Text>
              </View>
            ) : (
              scanResult.detectedAssets.map((item, index) => {
                const selected = selectedIndices.has(index);
                return (
                  <TouchableOpacity
                    key={`${item.name}-${index}`}
                    style={[
                      styles.detectedRow,
                      {
                        backgroundColor: colors.background,
                        borderColor: selected ? colors.primary : colors.border,
                        borderRadius: colors.radius,
                      },
                    ]}
                    onPress={() => toggleSelection(index)}
                    activeOpacity={0.8}
                  >
                    <View
                      style={[
                        styles.checkbox,
                        {
                          backgroundColor: selected ? colors.primary : "transparent",
                          borderColor: selected ? colors.primary : colors.border,
                        },
                      ]}
                    >
                      {selected && (
                        <Feather
                          name="check"
                          size={13}
                          color={colors.primaryForeground}
                        />
                      )}
                    </View>
                    <View style={styles.detectedInfo}>
                      <View style={styles.detectedTop}>
                        <Text
                          style={[styles.detectedName, { color: colors.foreground }]}
                          numberOfLines={1}
                        >
                          {item.name}
                        </Text>
                        <Text style={[styles.detectedPrice, { color: colors.foreground }]}>
                          {fmtDollars(item.estimatedValueDollars)}
                        </Text>
                      </View>
                      <Text style={[styles.detectedMeta, { color: colors.mutedForeground }]}>
                        {item.category} · {item.condition} · Cliff in {item.depreciationCliffDays}d
                      </Text>
                      <Text
                        style={[styles.detectedRec, { color: colors.mutedForeground }]}
                        numberOfLines={2}
                      >
                        {item.sellRecommendation}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })
            )}
          </View>
        )}
      </ScrollView>

      {scanResult && scanResult.detectedAssets.length > 0 && (
        <View
          style={[
            styles.footer,
            {
              backgroundColor: colors.background,
              borderTopColor: colors.border,
              paddingBottom: Math.max(insets.bottom, 16),
            },
          ]}
        >
          <TouchableOpacity
            style={[
              styles.importBtn,
              { backgroundColor: colors.primary, borderRadius: colors.radius },
              (selectedAssets.length === 0 || importMutation.isPending) &&
                styles.disabledBtn,
            ]}
            onPress={handleImport}
            disabled={selectedAssets.length === 0 || importMutation.isPending}
            activeOpacity={0.85}
          >
            {importMutation.isPending ? (
              <ActivityIndicator size="small" color={colors.primaryForeground} />
            ) : (
              <Text style={[styles.importBtnText, { color: colors.primaryForeground }]}>
                Import Selected ({selectedAssets.length})
              </Text>
            )}
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, gap: 14 },
  subtitle: { fontSize: 13, fontFamily: "Inter_400Regular", lineHeight: 19 },
  pickerRow: { flexDirection: "row", gap: 10 },
  pickerBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 13,
  },
  secondaryPickerBtn: { borderWidth: 1 },
  pickerBtnText: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  previewWrap: { borderWidth: 1, overflow: "hidden" },
  previewImage: { width: "100%", height: 200 },
  statusCard: {
    borderWidth: 1,
    padding: 24,
    alignItems: "center",
    gap: 8,
  },
  statusTitle: { fontSize: 15, fontFamily: "Inter_700Bold" },
  statusSub: { fontSize: 13, fontFamily: "Inter_400Regular", textAlign: "center" },
  errorCard: {
    borderWidth: 1,
    padding: 18,
    alignItems: "center",
    gap: 8,
  },
  errorTitle: { fontSize: 15, fontFamily: "Inter_700Bold" },
  errorText: { fontSize: 13, fontFamily: "Inter_400Regular", textAlign: "center" },
  retryBtn: { paddingHorizontal: 18, paddingVertical: 10, marginTop: 4 },
  retryBtnText: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  resultsSection: { gap: 10 },
  summaryCard: { borderWidth: 1, padding: 14, gap: 6 },
  summaryTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  summaryTitle: { fontSize: 15, fontFamily: "Inter_700Bold" },
  summaryValue: { fontSize: 16, fontFamily: "Inter_700Bold" },
  summaryNotes: { fontSize: 12, fontFamily: "Inter_400Regular", lineHeight: 17 },
  emptyDetected: { alignItems: "center", paddingVertical: 24, gap: 10 },
  emptyDetectedText: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
  },
  detectedRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    borderWidth: 1,
    padding: 12,
    gap: 12,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  detectedInfo: { flex: 1, gap: 4 },
  detectedTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  detectedName: { flex: 1, fontSize: 14, fontFamily: "Inter_600SemiBold" },
  detectedPrice: { fontSize: 14, fontFamily: "Inter_700Bold" },
  detectedMeta: { fontSize: 12, fontFamily: "Inter_500Medium" },
  detectedRec: { fontSize: 12, fontFamily: "Inter_400Regular", lineHeight: 17 },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  importBtn: {
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  disabledBtn: { opacity: 0.6 },
  importBtnText: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
});
