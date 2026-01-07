// AUSF
export const AUSF_ISSUER_CODE = 'AUSF';
export const AUSF_ISSUER_PROGRAM_ID = '251017115503290ID1ISP5473691';
export const AUSF_ISSUER_LOGIN_MOBILE = '919000100001';
export const AUSF_ISSUER_LOGIN_OTP = '111111';


//CSC
export const CSC_ISSUER_CODE = 'CSC';
export const CSC_ISSUER_PROGRAM_ID = '250918150803444ID1ISP5473690';
export const CSC_ISSUER_LOGIN_MOBILE = '919000100002';  // CSC-specific mobile
export const CSC_ISSUER_LOGIN_OTP = '111111';

// IOB
export const IOB_ISSUER_CODE = 'IOB';
export const IOB_BRANCH_IDS: Record<string, string> = {
    qa: '250917052034314ID1BID6558511', // Head Office QA
    sb: '251120124825274ID1BID7600080', // Head Office SB
};
export const IOB_PROGRAM_IDS = {
    NO_KYC_NCMC: '250911150802241ID1ISP5477372',
    GIFT_CARD: '250925182337241ID1ISP5456321',
    GPR_RUPAY: '251118114502241ID1ISP8762912'
};
export const IOB_ISSUER_LOGIN_MOBILE = '919000100003';
export const IOB_ISSUER_LOGIN_OTP = '111111';

// JUNIO
export const JUNIO_ISSUER_CODE = 'JUNIO';
export const JUNIO_ISSUER_LOGIN_MOBILE = '919000100004';
export const JUNIO_ISSUER_LOGIN_OTP = '111111';
export const JUNIO_ISSUER_PROGRAM_ID = '251219152503290ID1ISP5432453';


// NCMC Wallet Configuration
export const AUSF_ENABLE_NCMC_WALLET = false;
export const AUSF_ONLY_NCMC = false;

export const CSC_ENABLE_NCMC_WALLET = false;    // Set to true to enable NCMC wallet for CSC
export const CSC_ONLY_NCMC = false;             // Set to true for NoKYC NCMC card programs for CSC

// Issuer login credentials map
export const ISSUER_LOGIN_CREDENTIALS = {
    AUSF: {
        mobile: AUSF_ISSUER_LOGIN_MOBILE,
        otp: AUSF_ISSUER_LOGIN_OTP,
    },
    CSC: {
        mobile: CSC_ISSUER_LOGIN_MOBILE,
        otp: CSC_ISSUER_LOGIN_OTP,
    },
    IOB: {
        mobile: IOB_ISSUER_LOGIN_MOBILE,
        otp: IOB_ISSUER_LOGIN_OTP,
    },
    JUNIO: {
        mobile: JUNIO_ISSUER_LOGIN_MOBILE,
        otp: JUNIO_ISSUER_LOGIN_OTP,
    },
} as const;
