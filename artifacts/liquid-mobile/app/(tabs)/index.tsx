import { Feather } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import {
  getGetPortfolioQueryOptions,
  setBaseUrl,
} from "@workspace/api-client-react";
import { useRouter } from "expo-router";
import React, { useCallback } from "react";
import {
  ActivityIndicator,
  FlatList,
  Platform,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AssetCard } from "@/components/AssetCard";
import { BrandHeader } from "@/components/BrandHeader";
import { MetricCard } from "@/components/MetricCard";
import { QueryErrorView } from "@/components/QueryErrorView";
import { useColors } from "@/hooks/useColors";
import { useMobileAuth } from "@/lib/auth";

if (process.env.EXPO_PUBLIC_DOMAIN) {
  setBaseUrl(`https://${process.env.EXPO_PUBLIC_DOMAIN}`);
}

function fmt(dollars: number) {
  return `$${dollars.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
}

export default function PortfolioScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { isLoaded, isSignedIn, isGuestMode } = useMobileAuth();

  const { data, isLoading, isError, error, refetch, isRefetching } = useQuery({
    ...getGetPortfolioQueryOptions(),
    enabled: isLoaded && (isSignedIn || isGuestMode),
  });

  const portfolio = data?.portfolio ?? [];
  const metrics = data?.metrics;
  const headerTop = Platform.OS === "web" ? Math.max(insets.top, 67) : insets.top;

  const renderItem = useCallback(
    ({ item }: { item: (typeof portfolio)[0] }) => (
      <AssetCard asset={item} onUpdated={() => refetch()} />
    ),
    [refetch],
  );

  const ListHeader = (
    <View style={[styles.listHeader, { paddingTop: headerTop + 12 }]}>
      <BrandHeader />

      <View style={styles.headerActions}>
        <TouchableOpacity
          style={[
            styles.primaryActionBtn,
            { backgroundColor: colors.primary, borderRadius: colors.radius },
          ]}
          onPress={() => router.push("/add-item")}
          activeOpacity={0.85}
        >
          <Feather name="plus" size={16} color={colors.primaryForeground} />
          <Text style={[styles.primaryActionText, { color: colors.primaryForeground }]}>
            Add Item
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[
            styles.secondaryActionBtn,
            {
              backgroundColor: colors.secondary,
              borderColor: colors.primary + "35",
              borderRadius: colors.radius,
            },
          ]}
          onPress={() => router.push("/scan-items")}
          activeOpacity={0.85}
        >
          <Feather name="camera" size={16} color={colors.secondaryForeground} />
          <Text style={[styles.secondaryActionText, { color: colors.secondaryForeground }]}>
            Scan Items
          </Text>
        </TouchableOpacity>
      </View>

      <View
        style={[
          styles.heroCard,
          {
            backgroundColor: colors.background,
            borderColor: colors.border,
            borderRadius: colors.radius,
          },
        ]}
      >
        <Text style={[styles.heroLabel, { color: colors.mutedForeground }]}>Portfolio Value</Text>
        <Text style={[styles.heroValue, { color: colors.foreground }]}>
          {metrics ? fmt(metrics.totalNetWorth) : "—"}
        </Text>
        <Text style={[styles.heroSub, { color: colors.mutedForeground }]}>
          {portfolio.length} {portfolio.length === 1 ? "item" : "items"} tracked
        </Text>
      </View>

      <View style={styles.metricRow}>
        <MetricCard
          label="Capital at Risk"
          value={metrics ? fmt(metrics.capitalAtRisk) : "—"}
          sub="within 15 days"
        />
        <MetricCard label="Items" value={String(portfolio.length)} sub="in portfolio" />
      </View>

      <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Your Items</Text>
    </View>
  );

  if (isLoading) {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background, paddingTop: headerTop }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (isError) {
    return (
      <QueryErrorView
        error={error}
        resourceLabel="portfolio"
        onRetry={() => refetch()}
        paddingTop={headerTop}
      />
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <FlatList
        data={portfolio}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        ListHeaderComponent={ListHeader}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + (Platform.OS === "web" ? 34 : 100) },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={isRefetching}
            onRefresh={refetch}
            tintColor={colors.primary}
          />
        }
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <View
            style={[
              styles.emptyState,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                borderRadius: colors.radius,
              },
            ]}
          >
            <Feather name="package" size={38} color={colors.mutedForeground} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
              No items in your portfolio
            </Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
              Add an item manually or scan your desk with the camera to start tracking depreciation cliffs.
            </Text>
            <View style={styles.emptyActions}>
              <TouchableOpacity
                style={[
                  styles.primaryActionBtn,
                  { backgroundColor: colors.primary, borderRadius: colors.radius },
                ]}
                onPress={() => router.push("/add-item")}
                activeOpacity={0.85}
              >
                <Feather name="plus" size={16} color={colors.primaryForeground} />
                <Text style={[styles.primaryActionText, { color: colors.primaryForeground }]}>
                  Add Item
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.secondaryActionBtn,
                  {
                    backgroundColor: colors.background,
                    borderColor: colors.border,
                    borderRadius: colors.radius,
                  },
                ]}
                onPress={() => router.push("/scan-items")}
                activeOpacity={0.85}
              >
                <Feather name="camera" size={16} color={colors.foreground} />
                <Text style={[styles.secondaryActionText, { color: colors.foreground }]}>
                  Scan Items
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  centered: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  content: { flexGrow: 1, paddingHorizontal: 16, gap: 0 },
  listHeader: { gap: 14, marginBottom: 8 },
  headerActions: { flexDirection: "row", gap: 10 },
  primaryActionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 11,
    paddingHorizontal: 12,
  },
  primaryActionText: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  secondaryActionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderWidth: 1,
    paddingVertical: 11,
    paddingHorizontal: 12,
  },
  secondaryActionText: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  heroCard: { padding: 20, borderWidth: 1, gap: 4 },
  heroLabel: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  heroValue: { fontSize: 36, fontFamily: "Inter_700Bold", letterSpacing: -1 },
  heroSub: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 4 },
  metricRow: { flexDirection: "row", gap: 10 },
  sectionTitle: { fontSize: 18, fontFamily: "Inter_700Bold", marginTop: 4 },
  emptyState: {
    alignItems: "center",
    gap: 10,
    padding: 24,
    marginTop: 8,
    borderWidth: 1,
  },
  emptyTitle: { fontSize: 16, fontFamily: "Inter_700Bold", textAlign: "center" },
  emptyText: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 19,
  },
  emptyActions: { flexDirection: "row", gap: 10, width: "100%", marginTop: 6 },
});
