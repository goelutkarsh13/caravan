"use client";

import { useActionState } from "react";
import { joinTripAction } from "@/app/actions";

export function JoinForm({ inviteCode }: { inviteCode: string }) {
  const [state, action, pending] = useActionState(joinTripAction, undefined);
  return (
    <form action={action} className="card space-y-3">
      <input type="hidden" name="inviteCode" value={inviteCode} />
      <label className="block space-y-1">
        <span className="text-sm font-medium">Your name</span>
        <input name="yourName" className="input" placeholder="How the group knows you" required />
      </label>
      {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
      <button className="btn w-full" disabled={pending}>
        {pending ? "Joining…" : "Join trip"}
      </button>
    </form>
  );
}
