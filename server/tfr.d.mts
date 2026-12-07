export function notamIdFromKey(key: string): string;
export function detailFile(id: string): string | null;
export function faaPageFile(id: string): string | null;
export function altBand(
  codeU: string,
  valU: string,
  uomU: string,
  codeL: string,
  valL: string,
  uomL: string,
): string;
export function parseTfrXml(xml: string): {
  authority: string;
  location: string;
  state: string;
  artcc: string;
  begin: string;
  end: string;
  localName: string;
  areas: { name: string; altitude: string; radius: string }[];
};
