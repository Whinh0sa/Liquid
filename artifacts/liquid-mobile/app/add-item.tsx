import { Feather } from "@expo/vector-icons";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  customFetch,
  getGetPortfolioQueryKey,
} from "@workspace/api-client-react";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useColors } from "@/hooks/useColors";
import { getPlainErrorMessage } from "@/lib/errors";

const CATEGORIES = [
  "TECH",
  "FASHION",
  "AUDIO",
  "CAMERA",
  "GAMING",
  "WATCH",
  "SNEAKER",
  "OTHER",
] as const;

type AssetCategory = (typeof CATEGORIES)[number];

interface CreateAssetPayload {
  category: AssetCategory;
  make: string;
  model: string;
  storageCapacity?: string;
  purchasePrice: number;
  currentEstimatedValue: number;
  projectedDrop: number;
  cliffDate: string;
  cliffReason?: string;
  status: "HOLD" | "ACTION_REQUIRED";
}

export default function AddItemScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const queryClient = useQueryClient();

  const [category, setCategory] = useState<AssetCategory>("TECH");
  const [make, setMake] = useState("");
  const [model, setModel] = useState("");
  const [storageCapacity, setStorageCapacity] = useState("");
  const [purchasePrice, setPurchasePrice] = useState("");
  const [currentValue, setCurrentValue] = useState("");
  const [cliffDays, setCliffDays] = useState("60");
  const [projectedDrop, setProjectedDrop] = useState("");
  const [cliffReason, setCliffReason] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);

  const createMutation = useMutation({
    mutationFn: (payload: CreateAssetPayload) =>
      customFetch("/api/portfolio", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: getGetPortfolioQueryKey(),
      });
      if (Platform.OS !== "web") {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
      Alert.alert(
        "Item Added",
        `${make.trim()} ${model.trim()} is now tracked in your portfolio.`,
        [{ text: "OK", onPress: () => router.back() }],
      );
    },
    onError: (err) => {
      const message = getPlainErrorMessage(
        err,
        "We couldn't save this item right now. Please try again.",
      );
      Alert.alert("Could Not Add Item", message);
    },
  });

  function handleSubmit() {
    const trimmedMake = make.trim();
    const trimmedModel = model.trim();
    const parsedPurchase = Number(purchasePrice.replace(/[^0-9.]/g, ""));
    const parsedCurrent = Number(currentValue.replace(/[^0-9.]/g, ""));
    const parsedCliffDays = Number(cliffDays.replace(/[^0-9]/g, ""));
    const parsedDrop = projectedDrop.trim()
      ? Number(projectedDrop.replace(/[^0-9.]/g, ""))
      : Math.round(parsedCurrent * 0.1 * 100) / 100;

    if (!trimmedMake) {
      setValidationError("Brand / make is required (e.g. Apple, Sony).");
      return;
    }
    if (!trimmedModel) {
      setValidationError("Model name is required (e.g. MacBook Pro 14 M3).");
      return;
    }
    if (!Number.isFinite(parsedPurchase) || parsedPurchase <= 0) {
      setValidationError("Enter a valid purchase price greater than $0.");
      return;
    }
    if (!Number.isFinite(parsedCurrent) || parsedCurrent <= 0) {
      setValidationError("Enter a valid current resale value greater than $0.");
      return;
    }
    if (!Number.isFinite(parsedCliffDays) || parsedCliffDays < 0 || parsedCliffDays > 3650) {
      setValidationError("Enter depreciation cliff days between 0 and 3650.");
      return;
    }
    if (!Number.isFinite(parsedDrop) || parsedDrop < 0) {
      setValidationError("Projected drop must be $0 or greater.");
      return;
    }

    setValidationError(null);

    const purchaseCents = Math.max(1, Math.round(parsedPurchase * 100));
    const currentCents = Math.max(1, Math.round(parsedCurrent * 100));
    const dropCents = Math.max(0, Math.round(parsedDrop * 100));

    const cliffDate = new Date();
    cliffDate.setDate(cliffDate.getDate() + Math.round(parsedCliffDays));
    cliffDate.setHours(12, 0, 0, 0);

    const payload: CreateAssetPayload = {
      category,
      make: trimmedMake.slice(0, 80),
      model: trimmedModel.slice(0, 120),
      storageCapacity: storageCapacity.trim()
        ? storageCapacity.trim().slice(0, 40)
        : undefined,
      purchasePrice: purchaseCents,
      currentEstimatedValue: currentCents,
      projectedDrop: dropCents,
      cliffDate: cliffDate.toISOString(),
      cliffReason: cliffReason.trim()
        ? cliffReason.trim().slice(0, 255)
        : "Lifecycle depreciation event",
      status: parsedCliffDays <= 14 ? "ACTION_REQUIRED" : "HOLD",
    };

    createMutation.mutate(payload);
  }

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: colors.background }]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(insets.bottom, 24) + 16 },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
          Track a physical item to monitor its resale value and depreciation cliff.
        </Text>

        {validationError && (
          <View
            style={[
              styles.errorBox,
              {
                backgroundColor: "#FEF2F2",
                borderColor: colors.destructive + "40",
                borderRadius: colors.radius,
              },
            ]}
          >
            <Feather name="alert-circle" size={16} color={colors.destructive} />
            <Text style={[styles.errorText, { color: colors.destructive }]}>
              {validationError}
            </Text>
          </View>
        )}

        <View style={styles.field}>
          <Text style={[styles.label, { color: colors.foreground }]}>Category</Text>
          <View style={styles.chipGrid}>
            {CATEGORIES.map((cat) => {
              const selected = cat === category;
              return (
                <TouchableOpacity
                  key={cat}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: selected ? colors.primary : colors.card,
                      borderColor: selected ? colors.primary : colors.border,
                      borderRadius: colors.radius,
                    },
                  ]}
                  onPress={() => setCategory(cat)}
                >
                  <Text
                    style={[
                      styles.chipText,
                      {
                        color: selected ? colors.primaryForeground : colors.foreground,
                      },
                    ]}
                  >
                    {cat}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        <View style={styles.row}>
          <View style={[styles.field, styles.half]}>
            <Text style={[styles.label, { color: colors.foreground }]}>Brand / Make *</Text>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  color: colors.foreground,
                  borderRadius: colors.radius,
                },
              ]}
              placeholder="Apple"
              placeholderTextColor={colors.mutedForeground}
              value={make}
              onChangeText={setMake}
              editable={!createMutation.isPending}
            />
          </View>

          <View style={[styles.field, styles.half]}>
            <Text style={[styles.label, { color: colors.foreground }]}>Storage / Variant</Text>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  color: colors.foreground,
                  borderRadius: colors.radius,
                },
              ]}
              placeholder="256GB (optional)"
              placeholderTextColor={colors.mutedForeground}
              value={storageCapacity}
              onChangeText={setStorageCapacity}
              editable={!createMutation.isPending}
            />
          </View>
        </View>

        <View style={styles.field}>
          <Text style={[styles.label, { color: colors.foreground }]}>Model *</Text>
          <TextInput
            style={[
              styles.input,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                color: colors.foreground,
                borderRadius: colors.radius,
              },
            ]}
            placeholder="MacBook Pro 14 M3"
            placeholderTextColor={colors.mutedForeground}
            value={model}
            onChangeText={setModel}
            editable={!createMutation.isPending}
          />
        </View>

        <View style={styles.row}>
          <View style={[styles.field, styles.half]}>
            <Text style={[styles.label, { color: colors.foreground }]}>Purchase Price ($) *</Text>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  color: colors.foreground,
                  borderRadius: colors.radius,
                },
              ]}
              placeholder="1999"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="decimal-pad"
              value={purchasePrice}
              onChangeText={setPurchasePrice}
              editable={!createMutation.isPending}
            />
          </View>

          <View style={[styles.field, styles.half]}>
            <Text style={[styles.label, { color: colors.foreground }]}>Current Value ($) *</Text>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  color: colors.foreground,
                  borderRadius: colors.radius,
                },
              ]}
              placeholder="1550"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="decimal-pad"
              value={currentValue}
              onChangeText={setCurrentValue}
              editable={!createMutation.isPending}
            />
          </View>
        </View>

        <View style={styles.row}>
          <View style={[styles.field, styles.half]}>
            <Text style={[styles.label, { color: colors.foreground }]}>Cliff In (days)</Text>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  color: colors.foreground,
                  borderRadius: colors.radius,
                },
              ]}
              placeholder="60"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="number-pad"
              value={cliffDays}
              onChangeText={setCliffDays}
              editable={!createMutation.isPending}
            />
          </View>

          <View style={[styles.field, styles.half]}>
            <Text style={[styles.label, { color: colors.foreground }]}>Projected Drop ($)</Text>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  color: colors.foreground,
                  borderRadius: colors.radius,
                },
              ]}
              placeholder="Auto (10%)"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="decimal-pad"
              value={projectedDrop}
              onChangeText={setProjectedDrop}
              editable={!createMutation.isPending}
            />
          </View>
        </View>

        <View style={styles.field}>
          <Text style={[styles.label, { color: colors.foreground }]}>Cliff Reason</Text>
          <TextInput
            style={[
              styles.input,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                color: colors.foreground,
                borderRadius: colors.radius,
              },
            ]}
            placeholder="e.g. Next-gen release expected"
            placeholderTextColor={colors.mutedForeground}
            value={cliffReason}
            onChangeText={setCliffReason}
            editable={!createMutation.isPending}
          />
        </View>

        <TouchableOpacity
          style={[
            styles.submitBtn,
            { backgroundColor: colors.primary, borderRadius: colors.radius },
            createMutation.isPending && styles.disabledBtn,
          ]}
          onPress={handleSubmit}
          disabled={createMutation.isPending}
          activeOpacity={0.85}
        >
          {createMutation.isPending ? (
            <ActivityIndicator size="small" color={colors.primaryForeground} />
          ) : (
            <Text style={[styles.submitText, { color: colors.primaryForeground }]}>
              Save to Portfolio
            </Text>
          )}
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, gap: 14 },
  subtitle: { fontSize: 13, fontFamily: "Inter_400Regular", lineHeight: 19 },
  errorBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    borderWidth: 1,
    padding: 12,
  },
  errorText: { flex: 1, fontSize: 13, fontFamily: "Inter_500Medium", lineHeight: 18 },
  field: { gap: 6 },
  row: { flexDirection: "row", gap: 10 },
  half: { flex: 1 },
  label: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  input: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    fontFamily: "Inter_400Regular",
  },
  chipGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  chipText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },
  submitBtn: {
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 6,
  },
  disabledBtn: { opacity: 0.7 },
  submitText: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
});
