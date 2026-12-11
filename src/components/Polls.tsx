"use client";

import { useState, useTransition } from "react";
import {
  addOptionAction,
  closePollAction,
  createPollAction,
  setVoteAction,
  type ActionResult,
} from "@/app/t/[tripId]/actions";
import type { PollResult } from "@/server/polls";

type Kind = PollResult["kind"];

const KIND_LABEL: Record<Kind, string> = {
  DATES: "Dates",
  PLACE: "Place",
  STAY: "Stay",
  OTHER: "Other",
};

interface Props {
  tripId: string;
  polls: PollResult[];
  me: { id: string; role: string };
  memberName: (id: string) => string;
  memberCount: number;
  /** Call after a successful write: refetches and tells everyone else to. */
  onChanged: () => void;
}

export function Polls(props: Props) {
  const [creating, setCreating] = useState(false);
  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-semibold">Decisions</h2>
        {!creating && (
          <button className="btn" onClick={() => setCreating(true)}>
            New poll
          </button>
        )}
      </div>
      {creating && <CreatePoll {...props} onDone={() => setCreating(false)} />}
      {props.polls.length === 0 && !creating && (
        <p className="text-sm text-stone-500">
          Put the dates, places or stays to a vote instead of chasing replies in the group chat.
        </p>
      )}
      {props.polls.map((poll) => (
        <PollCard key={poll.id} {...props} poll={poll} />
      ))}
    </section>
  );
}

function useAction(onChanged: () => void) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (fn: () => Promise<ActionResult>, after?: () => void) =>
    start(async () => {
      const res = await fn();
      if (res.ok) {
        setError(null);
        onChanged();
        after?.();
      } else {
        setError(res.error);
      }
    });
  return { pending, error, run };
}

function PollCard({ poll, tripId, me, memberName, memberCount, onChanged }: Props & { poll: PollResult }) {
  const { pending, error, run } = useAction(onChanged);
  const [newOption, setNewOption] = useState("");
  const voted = new Set(poll.options.filter((o) => o.voterIds.includes(me.id)).map((o) => o.id));
  const voters = new Set(poll.options.flatMap((o) => o.voterIds));
  const canClose = !poll.closed && (me.role === "ORGANISER" || poll.createdById === me.id);

  return (
    <div className="card space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-stone-400">
            {KIND_LABEL[poll.kind]} · {poll.multiChoice ? "pick any" : "pick one"} ·{" "}
            {voters.size}/{memberCount} voted
          </p>
          <h3 className="font-medium">{poll.question}</h3>
        </div>
        {poll.closed ? (
          <span className="rounded bg-stone-100 px-2 py-0.5 text-xs text-stone-600">Closed</span>
        ) : (
          canClose && (
            <button
              className="btn-ghost text-xs"
              disabled={pending}
              onClick={() => run(() => closePollAction(tripId, poll.id))}
            >
              Close voting
            </button>
          )
        )}
      </div>

      <ul className="space-y-2">
        {poll.options.map((o) => {
          const share = voters.size ? (o.voterIds.length / Math.max(voters.size, 1)) * 100 : 0;
          const leading = poll.leaders.includes(o.id);
          return (
            <li key={o.id}>
              <label
                className={`relative flex cursor-pointer items-center gap-3 overflow-hidden rounded-md border px-3 py-2 ${
                  voted.has(o.id) ? "border-brand" : "border-stone-200"
                } ${poll.closed ? "cursor-default" : ""}`}
              >
                <span
                  className={`absolute inset-y-0 left-0 ${leading ? "bg-brand-soft" : "bg-stone-100"}`}
                  style={{ width: `${share}%` }}
                />
                <input
                  type={poll.multiChoice ? "checkbox" : "radio"}
                  name={poll.id}
                  className="relative accent-teal-700"
                  checked={voted.has(o.id)}
                  disabled={poll.closed || pending}
                  onChange={(e) => run(() => setVoteAction(tripId, poll.id, o.id, e.target.checked))}
                />
                <span className="relative flex-1 text-sm">
                  {o.label}
                  {o.startDate && (
                    <span className="ml-2 text-stone-500">
                      {o.startDate}
                      {o.endDate && o.endDate !== o.startDate ? ` → ${o.endDate}` : ""}
                    </span>
                  )}
                  {o.url && /^https?:\/\//.test(o.url) && (
                    <a href={o.url} target="_blank" rel="noreferrer noopener" className="ml-2 text-brand underline">
                      link
                    </a>
                  )}
                </span>
                <span className="relative text-xs text-stone-500" title={o.voterIds.map(memberName).join(", ")}>
                  {o.voterIds.length > 0 ? o.voterIds.map(memberName).join(", ") : "–"}
                </span>
              </label>
            </li>
          );
        })}
      </ul>

      {!poll.closed && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!newOption.trim()) return;
            run(() => addOptionAction(tripId, poll.id, { label: newOption.trim() }), () => setNewOption(""));
          }}
        >
          <input
            className="input"
            value={newOption}
            onChange={(e) => setNewOption(e.target.value)}
            placeholder="Suggest another option"
          />
          <button className="btn-ghost shrink-0 border border-stone-300" disabled={pending}>
            Add
          </button>
        </form>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}

interface DraftOption {
  label: string;
  url: string;
  startDate: string;
  endDate: string;
}

const emptyOption = (): DraftOption => ({ label: "", url: "", startDate: "", endDate: "" });

function CreatePoll({ tripId, onChanged, onDone }: Props & { onDone: () => void }) {
  const { pending, error, run } = useAction(onChanged);
  const [question, setQuestion] = useState("");
  const [kind, setKind] = useState<Kind>("DATES");
  const [multiChoice, setMultiChoice] = useState(false);
  const [options, setOptions] = useState<DraftOption[]>([emptyOption(), emptyOption()]);
  const update = (i: number, patch: Partial<DraftOption>) =>
    setOptions((os) => os.map((o, j) => (j === i ? { ...o, ...patch } : o)));

  return (
    <form
      className="card space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const filled = options
          .filter((o) => o.label.trim() || o.startDate)
          .map((o) => ({
            label: o.label.trim() || [o.startDate, o.endDate].filter(Boolean).join(" → "),
            url: o.url.trim() || undefined,
            startDate: o.startDate || undefined,
            endDate: o.endDate || undefined,
          }));
        run(() => createPollAction(tripId, { question, kind, multiChoice, options: filled }), onDone);
      }}
    >
      <input
        className="input"
        value={question}
        onChange={(e) => setQuestion(e.target.value)}
        placeholder="Which weekend works?"
        aria-label="Question"
        required
      />
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <select className="input w-auto" value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
          {Object.entries(KIND_LABEL).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={multiChoice} onChange={(e) => setMultiChoice(e.target.checked)} />
          People can pick more than one
        </label>
      </div>
      <div className="space-y-2">
        {options.map((o, i) => (
          <div key={i} className="flex flex-wrap gap-2">
            {kind === "DATES" && (
              <>
                <input type="date" className="input w-auto" value={o.startDate} onChange={(e) => update(i, { startDate: e.target.value })} aria-label="From" />
                <input type="date" className="input w-auto" value={o.endDate} onChange={(e) => update(i, { endDate: e.target.value })} aria-label="To" />
              </>
            )}
            <input
              className="input min-w-40 flex-1"
              value={o.label}
              onChange={(e) => update(i, { label: e.target.value })}
              placeholder={kind === "DATES" ? "Label (optional)" : `Option ${i + 1}`}
            />
            {(kind === "STAY" || kind === "PLACE") && (
              <input
                className="input min-w-40 flex-1"
                value={o.url}
                onChange={(e) => update(i, { url: e.target.value })}
                placeholder="Link (optional)"
              />
            )}
          </div>
        ))}
        <button type="button" className="btn-ghost" onClick={() => setOptions((os) => [...os, emptyOption()])}>
          + Another option
        </button>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={onDone}>
          Cancel
        </button>
        <button className="btn" disabled={pending}>
          Create poll
        </button>
      </div>
    </form>
  );
}
