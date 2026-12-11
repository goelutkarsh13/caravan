import { CreateTripForm } from "@/components/CreateTripForm";

export default function Home() {
  return (
    <div className="mx-auto max-w-md space-y-6">
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold">Plan the trip in one place</h1>
        <p className="text-stone-600">
          One shared itinerary everyone can edit, and polls to settle the dates, places and stays.
          Friends join with a link, no sign-up.
        </p>
      </div>
      <CreateTripForm />
    </div>
  );
}
