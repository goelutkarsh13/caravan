"use client";

import { useState } from "react";
import type * as Y from "yjs";
import {
  addDay,
  addItem,
  getItemText,
  moveItem,
  removeDay,
  removeItem,
  setDayField,
  setItemField,
  type DayView,
  type ItemView,
} from "@/lib/itinerary/model";
import { useItinerary, type PresenceUser } from "@/hooks/useTripSync";
import { CollabText } from "./CollabText";

interface Props {
  doc: Y.Doc;
  undo: Y.UndoManager;
  me: { id: string };
  presence: PresenceUser[];
  myClientId: number;
  setFocus: (itemId: string | null) => void;
  memberName: (id: string) => string;
}

export function Itinerary(props: Props) {
  const { doc, undo } = props;
  const snap = useItinerary(doc);
  const [newDay, setNewDay] = useState("");

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-semibold">Itinerary</h2>
        <div className="flex gap-1">
          <button className="btn-ghost" onClick={() => undo.undo()} title="Undo your last change">
            ↶ Undo
          </button>
          <button className="btn-ghost" onClick={() => undo.redo()} title="Redo">
            ↷ Redo
          </button>
        </div>
      </div>

      {snap.days.length === 0 && (
        <p className="text-sm text-stone-500">
          No days yet. Add the first one below. Everyone on the trip can edit, live.
        </p>
      )}

      {snap.days.map((day, i) => (
        <DayCard
          key={day.id}
          {...props}
          day={day}
          dayNumber={i + 1}
          items={snap.itemsByDay[day.id] ?? []}
          days={snap.days}
        />
      ))}

      {snap.unscheduled.length > 0 && (
        <div className="card border-amber-300 bg-amber-50">
          <h3 className="font-medium">Unscheduled</h3>
          <p className="mb-2 text-xs text-stone-600">
            These were added to a day that someone deleted at the same time. Move them to a day to keep them.
          </p>
          <ul className="space-y-2">
            {snap.unscheduled.map((item) => (
              <ItemRow key={item.id} {...props} item={item} index={0} count={1} days={snap.days} />
            ))}
          </ul>
        </div>
      )}

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          addDay(doc, { label: newDay.trim() || `Day ${snap.days.length + 1}` });
          setNewDay("");
        }}
      >
        <input
          className="input"
          value={newDay}
          onChange={(e) => setNewDay(e.target.value)}
          placeholder={`Day ${snap.days.length + 1}`}
          aria-label="New day name"
        />
        <button className="btn shrink-0">Add day</button>
      </form>
    </section>
  );
}

function DayCard(props: Props & { day: DayView; dayNumber: number; items: ItemView[]; days: DayView[] }) {
  const { doc, day, items, me } = props;
  const [title, setTitle] = useState("");
  return (
    <div className="card space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-stone-400">
          Day {props.dayNumber}
        </span>
        <input
          className="min-w-0 flex-1 bg-transparent text-lg font-medium outline-none"
          value={day.label}
          onChange={(e) => setDayField(doc, day.id, "label", e.target.value)}
          aria-label="Day name"
        />
        <input
          type="date"
          className="rounded border border-stone-200 px-2 py-1 text-sm"
          value={day.date}
          onChange={(e) => setDayField(doc, day.id, "date", e.target.value)}
          aria-label="Date"
        />
        <button
          className="btn-ghost text-red-700"
          onClick={() => {
            if (items.length === 0 || confirmDelete(day.label, items.length)) removeDay(doc, day.id);
          }}
          title="Delete day"
        >
          Delete
        </button>
      </div>

      <ul className="space-y-2">
        {items.map((item, i) => (
          <ItemRow key={item.id} {...props} item={item} index={i} count={items.length} />
        ))}
      </ul>

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) return;
          addItem(doc, day.id, { title: title.trim(), createdBy: me.id });
          setTitle("");
        }}
      >
        <input
          className="input"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Add a plan, e.g. Lunch at Time Out Market"
          aria-label="New plan"
        />
        <button className="btn-ghost shrink-0 border border-stone-300">Add</button>
      </form>
    </div>
  );
}

function confirmDelete(label: string, count: number) {
  return window.confirm(`Delete "${label}" and its ${count} plan${count === 1 ? "" : "s"}?`);
}

function ItemRow(
  props: Props & { item: ItemView; index: number; count: number; days: DayView[] },
) {
  const { doc, item, index, count, days, presence, myClientId, setFocus } = props;
  const editors = presence.filter((p) => p.focusItemId === item.id && p.clientId !== myClientId);
  const title = getItemText(doc, item.id, "title");
  const notes = getItemText(doc, item.id, "notes");
  const focus = () => setFocus(item.id);
  const blur = () => setFocus(null);
  const ring = editors[0]?.color;

  return (
    <li
      className="rounded-md border border-stone-200 p-3"
      style={ring ? { boxShadow: `0 0 0 2px ${ring}` } : undefined}
    >
      <div className="flex items-start gap-2">
        <input
          className="w-20 shrink-0 rounded border border-stone-200 px-2 py-1 text-sm"
          value={item.time}
          placeholder="Time"
          aria-label="Time"
          onFocus={focus}
          onBlur={blur}
          onChange={(e) => setItemField(doc, item.id, "time", e.target.value)}
        />
        <div className="min-w-0 flex-1 space-y-1">
          {title && (
            <CollabText
              text={title}
              className="w-full bg-transparent font-medium outline-none"
              ariaLabel="Title"
              onFocus={focus}
              onBlur={blur}
            />
          )}
          <input
            className="w-full bg-transparent text-sm text-stone-600 outline-none"
            value={item.place}
            placeholder="Place or address"
            aria-label="Place"
            onFocus={focus}
            onBlur={blur}
            onChange={(e) => setItemField(doc, item.id, "place", e.target.value)}
          />
          <div className="flex items-center gap-2">
            <input
              className="min-w-0 flex-1 bg-transparent text-sm text-stone-600 outline-none"
              value={item.link}
              placeholder="Booking or map link"
              aria-label="Link"
              onFocus={focus}
              onBlur={blur}
              onChange={(e) => setItemField(doc, item.id, "link", e.target.value)}
            />
            {/^https?:\/\//.test(item.link) && (
              <a href={item.link} target="_blank" rel="noreferrer noopener" className="text-sm text-brand underline">
                Open
              </a>
            )}
          </div>
          {notes && (
            <CollabText
              text={notes}
              multiline
              className="w-full resize-none rounded bg-stone-50 px-2 py-1 text-sm outline-none"
              placeholder="Notes"
              ariaLabel="Notes"
              onFocus={focus}
              onBlur={blur}
            />
          )}
          {editors.length > 0 && (
            <p className="text-xs" style={{ color: ring }}>
              {editors.map((e) => e.name).join(", ")} editing
            </p>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <div className="flex">
            <button
              className="btn-ghost"
              disabled={index === 0}
              onClick={() => moveItem(doc, item.id, item.dayId, index - 1)}
              aria-label="Move up"
            >
              ↑
            </button>
            <button
              className="btn-ghost"
              disabled={index >= count - 1}
              onClick={() => moveItem(doc, item.id, item.dayId, index + 1)}
              aria-label="Move down"
            >
              ↓
            </button>
            <button className="btn-ghost text-red-700" onClick={() => removeItem(doc, item.id)} aria-label="Delete">
              ✕
            </button>
          </div>
          <select
            className="rounded border border-stone-200 text-xs"
            value={days.some((d) => d.id === item.dayId) ? item.dayId : ""}
            onChange={(e) => e.target.value && moveItem(doc, item.id, e.target.value, Number.MAX_SAFE_INTEGER)}
            aria-label="Move to day"
          >
            {!days.some((d) => d.id === item.dayId) && <option value="">Move to…</option>}
            {days.map((d, i) => (
              <option key={d.id} value={d.id}>
                Day {i + 1}
              </option>
            ))}
          </select>
          <span className="text-xs text-stone-400">by {props.memberName(item.createdBy)}</span>
        </div>
      </div>
    </li>
  );
}
