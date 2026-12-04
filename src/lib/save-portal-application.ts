import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { PortalSignupIntent } from "@/lib/portal-application";
import { dbPublicError } from "@/lib/public-error";

export type PortalApplicationResult = { error: string | null; message?: string };

const SAVE_ERROR = "Could not save that request.";

/**
 * Persist through the signed-in client. Only the request that actually changes
 * a row may send a notice. The insert also checks callback history under a
 * database lock in case an admin made a decision after the initial read.
 */
export async function savePortalApplication(
  supabase: SupabaseClient,
  request: PortalSignupIntent & { userId: string; automatic: boolean },
  prepareWrite: () => Promise<PortalApplicationResult | null>,
): Promise<PortalApplicationResult & { changed: boolean }> {
  const { kind, userId, requestId, organizationName, automatic } = request;
  const fields = { requested_target_id: requestId, organization_name: organizationName };
  const unchanged = { changed: false, error: null } as const;
  const failed = (error: Parameters<typeof dbPublicError>[0]) => ({
    changed: false,
    error: dbPublicError(error, SAVE_ERROR),
  });
  const readPending = () =>
    supabase
      .from("portal_applications")
      .select("id, requested_target_id, organization_name, updated_at")
      .eq("user_id", userId)
      .eq("kind", kind)
      .eq("status", "pending")
      .maybeSingle();
  const readMatching = (pendingOnly: boolean) => {
    let rows = supabase
      .from("portal_applications")
      .select("id")
      .eq("user_id", userId)
      .eq("kind", kind);
    if (pendingOnly) rows = rows.eq("status", "pending");
    rows = requestId
      ? rows.eq("requested_target_id", requestId)
      : rows.is("requested_target_id", null).eq("organization_name", organizationName);
    return rows.limit(1).maybeSingle();
  };

  let attempted = false;
  let updatedId: string | undefined;
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data: pending, error } = await readPending();
    if (error) return failed(error);
    if (
      pending &&
      (automatic ||
        (pending.requested_target_id === requestId && pending.organization_name === organizationName))
    ) {
      return unchanged;
    }

    if (!pending && (automatic || attempted)) {
      // Replaying a callback is not the same as deliberately applying again.
      const { data: matching, error } = await readMatching(false);
      if (error) return failed(error);
      if (matching) return unchanged;
    }
    if ((attempted && !pending) || (updatedId && updatedId !== pending?.id)) {
      return { changed: false, error: "That request is already decided." };
    }

    if (!attempted) {
      const stopped = await prepareWrite();
      if (stopped) {
        if (stopped.error) {
          // A concurrent request can win while we validate or reserve a slot.
          const matching = await readMatching(!automatic);
          if (matching.data) return unchanged;
        }
        return { changed: false, ...stopped };
      }
    }
    attempted = true;
    updatedId = pending?.id;

    const write = pending
      ? await supabase
          .from("portal_applications")
          .update(fields)
          .eq("id", pending.id)
          .eq("user_id", userId)
          .eq("status", "pending")
          .eq("updated_at", pending.updated_at)
          .select("id")
          .maybeSingle()
      : await supabase.rpc("insert_portal_application", {
          p_kind: kind,
          p_request_id: requestId,
          p_organization_name: organizationName,
          p_automatic: automatic,
        });

    if (write.data) return { changed: true, error: null };
    if (!pending && automatic && !write.error) return unchanged;
    if (write.error && write.error.code !== "23505") {
      // The insert rate trigger can run before uniqueness is checked.
      const matching = await readMatching(!automatic);
      return matching.data ? unchanged : failed(write.error);
    }
    // A competing insert/update won or staff decided the request. Re-read,
    // but do not insert a new row after trying to change a decided one.
  }
  return failed(null);
}
