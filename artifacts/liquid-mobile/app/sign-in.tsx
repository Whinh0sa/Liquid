import { useSignIn } from "@clerk/clerk-expo";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import {
  ActivityIndicator,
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
import { useMobileAuth } from "@/lib/auth";

function getClerkErrorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === "object" && "errors" in err) {
    const errors = (err as { errors?: Array<{ longMessage?: string; message?: string }> }).errors;
    const first = errors?.[0];
    if (first?.longMessage) return first.longMessage;
    if (first?.message) return first.message;
  }
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

function ClerkSignInForm() {
  const colors = useColors();
  const router = useRouter();
  const { signIn, setActive, isLoaded } = useSignIn();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSignIn() {
    if (!isLoaded || !signIn) return;

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError("Please enter both your email address and password.");
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const attempt = await signIn.create({
        identifier: trimmedEmail,
        password,
      });

      if (attempt.status === "complete" && attempt.createdSessionId) {
        await setActive({ session: attempt.createdSessionId });
        router.replace("/(tabs)");
      } else {
        setError(
          "Additional verification is required for this account. Please complete sign-in from your email or web dashboard.",
        );
      }
    } catch (err) {
      setError(
        getClerkErrorMessage(err, "Sign in failed. Please check your credentials and try again."),
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <View style={styles.form}>
      {error && (
        <View
          style={[
            styles.errorBox,
            { backgroundColor: "#FEF2F2", borderColor: colors.destructive + "40", borderRadius: colors.radius },
          ]}
        >
          <Feather name="alert-circle" size={16} color={colors.destructive} />
          <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text>
        </View>
      )}

      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.foreground }]}>Email</Text>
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
          placeholder="you@example.com"
          placeholderTextColor={colors.mutedForeground}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          value={email}
          onChangeText={setEmail}
          editable={!submitting}
        />
      </View>

      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.foreground }]}>Password</Text>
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
          placeholder="Enter your password"
          placeholderTextColor={colors.mutedForeground}
          secureTextEntry
          autoComplete="password"
          value={password}
          onChangeText={setPassword}
          editable={!submitting}
          onSubmitEditing={handleSignIn}
        />
      </View>

      <TouchableOpacity
        style={[
          styles.primaryBtn,
          { backgroundColor: colors.primary, borderRadius: colors.radius },
          submitting && styles.disabledBtn,
        ]}
        onPress={handleSignIn}
        disabled={submitting || !isLoaded}
        activeOpacity={0.85}
      >
        {submitting ? (
          <ActivityIndicator size="small" color={colors.primaryForeground} />
        ) : (
          <Text style={[styles.primaryBtnText, { color: colors.primaryForeground }]}>
            Sign In
          </Text>
        )}
      </TouchableOpacity>

      <View style={styles.switchRow}>
        <Text style={[styles.switchLabel, { color: colors.mutedForeground }]}>
          New to Liquid?
        </Text>
        <TouchableOpacity onPress={() => router.push("/sign-up")}>
          <Text style={[styles.switchLink, { color: colors.primary }]}>Create account</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

export default function SignInScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { isClerkConfigured, enterGuestMode } = useMobileAuth();
  const [enteringGuest, setEnteringGuest] = useState(false);

  async function handleGuestPreview() {
    setEnteringGuest(true);
    try {
      await enterGuestMode();
      router.replace("/(tabs)");
    } finally {
      setEnteringGuest(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: colors.background }]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingTop: Math.max(insets.top, 24) + 24,
            paddingBottom: Math.max(insets.bottom, 24) + 24,
          },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.brandRow}>
          <Text style={[styles.brand, { color: colors.primary }]}>Liquid</Text>
          <View style={[styles.dot, { backgroundColor: colors.primary }]} />
        </View>

        <Text style={[styles.title, { color: colors.foreground }]}>
          Track your assets ahead of every cliff
        </Text>
        <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
          Sign in to sync your personal portfolio or explore the live demo in Guest Preview.
        </Text>

        {isClerkConfigured ? (
          <ClerkSignInForm />
        ) : (
          <View
            style={[
              styles.noticeBox,
              { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius },
            ]}
          >
            <Feather name="info" size={18} color={colors.primary} />
            <Text style={[styles.noticeText, { color: colors.mutedForeground }]}>
              Clerk authentication is not configured for this build (missing EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY). Continue in Guest Preview to explore the app.
            </Text>
          </View>
        )}

        <View style={styles.dividerRow}>
          <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
          <Text style={[styles.dividerText, { color: colors.mutedForeground }]}>or</Text>
          <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
        </View>

        <TouchableOpacity
          style={[
            styles.guestBtn,
            {
              backgroundColor: colors.secondary,
              borderColor: colors.primary + "35",
              borderRadius: colors.radius,
            },
          ]}
          onPress={handleGuestPreview}
          disabled={enteringGuest}
          activeOpacity={0.85}
        >
          {enteringGuest ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <>
              <Feather name="eye" size={16} color={colors.secondaryForeground} />
              <Text style={[styles.guestBtnText, { color: colors.secondaryForeground }]}>
                Continue in Guest Preview
              </Text>
            </>
          )}
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 20,
    justifyContent: "center",
    gap: 16,
  },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  brand: { fontSize: 28, fontFamily: "Inter_700Bold", letterSpacing: -0.6 },
  dot: { width: 10, height: 10, borderRadius: 10 },
  title: { fontSize: 24, fontFamily: "Inter_700Bold", letterSpacing: -0.4 },
  subtitle: { fontSize: 14, fontFamily: "Inter_400Regular", lineHeight: 20 },
  form: { gap: 14, marginTop: 8 },
  field: { gap: 6 },
  label: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  input: {
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    fontFamily: "Inter_400Regular",
  },
  errorBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    padding: 12,
    borderWidth: 1,
  },
  errorText: { flex: 1, fontSize: 13, fontFamily: "Inter_500Medium", lineHeight: 18 },
  noticeBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    padding: 14,
    borderWidth: 1,
    marginTop: 8,
  },
  noticeText: { flex: 1, fontSize: 13, fontFamily: "Inter_400Regular", lineHeight: 18 },
  primaryBtn: {
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
  },
  disabledBtn: { opacity: 0.7 },
  primaryBtnText: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  switchRow: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 6,
    marginTop: 4,
  },
  switchLabel: { fontSize: 13, fontFamily: "Inter_400Regular" },
  switchLink: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  dividerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginVertical: 4,
  },
  dividerLine: { flex: 1, height: 1 },
  dividerText: { fontSize: 12, fontFamily: "Inter_500Medium", textTransform: "uppercase" },
  guestBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderWidth: 1,
    paddingVertical: 14,
  },
  guestBtnText: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
});
