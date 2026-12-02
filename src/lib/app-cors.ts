import { NextResponse } from "next/server";

const HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Max-Age": "86400",
};

export function appCorsHeaders() {
  return HEADERS;
}

export function appJson(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: HEADERS });
}

export function appOptions() {
  return new NextResponse(null, { status: 204, headers: HEADERS });
}
