export let ORG_ID: string | null = null;
export let CARD_PROGRAM_ID: string | null = null;
export let CARD_PROGRAM_WALLET_ID: string | null = null;

export function setOrgId(id: string) {
  ORG_ID = id;
}

export function setCardProgramId(id: string) {
  CARD_PROGRAM_ID = id;
}

export function setCardProgramWalletId(id: string) {
  CARD_PROGRAM_WALLET_ID = id;
}

