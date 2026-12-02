"use client";

import { useEffect } from "react";

export function AppReturnLink({ target, cancelled }: { target: string; cancelled: boolean }) {
  useEffect(() => {
    window.location.replace(target);
  }, [target]);
  return (
    <a className="text-primary underline" href={target}>
      {cancelled ? "Return to the bag" : "Open MarketRegular"}
    </a>
  );
}
