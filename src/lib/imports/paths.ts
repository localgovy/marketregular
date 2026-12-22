export const IMPORT_DESK_PATH = "/owner-import";
export const IMPORT_FIXTURE_PATH = "/preview/smart-import";

export function isImportDeskPath(pathname: string) {
  return pathname === IMPORT_DESK_PATH || pathname === `${IMPORT_DESK_PATH}/`;
}
