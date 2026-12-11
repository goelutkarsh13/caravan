"use client";

import { useActionState } from "react";
import { createTripAction } from "@/app/actions";

export function CreateTripForm() {
  const [state, action, pending] = useActionState(createTripAction, undefined);
  return (
    <form action={action} className="card space-y-3">
      <label className="block space-y-1">
        <span className="text-sm font-medium">Trip name</span>
        <input name="tripName" className="input" placeholder="Lisbon long weekend" required />
      </label>
      <label className="block space-y-1">
        <span className="text-sm font-medium">Destination (optional)</span>
        <input name="destination" className="input" placeholder="Lisbon, Portugal" />
      </label>
      <label className="block space-y-1">
        <span className="text-sm font-medium">Your name</span>
        <input name="yourName" className="input" placeholder="Ana" required />
      </label>
      {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
      <button className="btn w-full" disabled={pending}>
        {pending ? "Creating…" : "Create trip"}
      </button>
    </form>
  );
}
