import Link from "next/link";

export function AuthLegalNote({ mode = "signup" }: { mode?: "signin" | "signup" | "request" }) {
  const lead =
    mode === "signin"
      ? "By signing in you agree to the"
      : mode === "request"
        ? "By sending this request you agree to the"
        : "By creating an account you agree to the";
  return (
    <p className="text-sm text-muted-foreground">
      {lead}{" "}
      <Link href="/terms" className="font-medium text-foreground hover:underline">
        Terms
      </Link>{" "}
      and the{" "}
      <Link href="/privacy" className="font-medium text-foreground hover:underline">
        Privacy policy
      </Link>
      .
    </p>
  );
}
