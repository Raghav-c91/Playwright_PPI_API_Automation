export let ORG_ID: string | null = null;
export let CARD_PROGRAM_ID: string | null = null;
export let CARD_PROGRAM_WALLET_ID: string | null = null;
export let VAN_NUMBER: string | null = null;
export let SUB_ORG_ID: string | null = null;
export let CLIENT_ID: string | null = null;
export let SUB_ORG_CLIENT_ID: string | null = null;

export function setOrgId(id: string) {
  ORG_ID = id;
}

export function setCardProgramId(id: string) {
  CARD_PROGRAM_ID = id;
}

export function setCardProgramWalletId(id: string) {
  CARD_PROGRAM_WALLET_ID = id;
}

export function setVanNumber(id: string) {
  VAN_NUMBER = id;
}

export function setSubOrgId(id: string) {
  SUB_ORG_ID = id;
}

export function setClientId(id: string) {
  CLIENT_ID = id;
}

export function setSubOrgClientId(id: string) {
  SUB_ORG_CLIENT_ID = id;
}
