export let ORG_ID: string | null = null;
export let CARD_PROGRAM_ID: string | null = null;
export let CARD_PROGRAM_WALLET_ID: string | null = null;
export let TCC_GPR_CARD_PROGRAM_ID: string | null = null;
export let TCC_GPR_WALLET_ID: string | null = null;
export let TCC_GIFT_CARD_PROGRAM_ID: string | null = null;
export let TCC_GIFT_WALLET_ID: string | null = null;

export function setOrgId(id: string) {
    ORG_ID = id;
}

export function setCardProgramId(id: string) {
    CARD_PROGRAM_ID = id;
}

export function setCardProgramWalletId(id: string) {
    CARD_PROGRAM_WALLET_ID = id;
}

export function setTccGprCardProgramId(id: string) {
    TCC_GPR_CARD_PROGRAM_ID = id;
}

export function setTccGprWalletId(id: string) {
    TCC_GPR_WALLET_ID = id;
}

export function setTccGiftCardProgramId(id: string) {
    TCC_GIFT_CARD_PROGRAM_ID = id;
}

export function setTccGiftWalletId(id: string) {
    TCC_GIFT_WALLET_ID = id;
}
