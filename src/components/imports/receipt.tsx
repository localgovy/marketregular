"use client";

export function ImportReceipt({
  changed,
  replay,
}: {
  changed: number;
  replay: boolean;
}) {
  return (
    <p className="text-base" role="status">
      {replay
        ? "That import was already saved."
        : changed === 0
          ? "Those prices already matched."
          : `${changed} ${changed === 1 ? "price" : "prices"} saved.`}
    </p>
  );
}
