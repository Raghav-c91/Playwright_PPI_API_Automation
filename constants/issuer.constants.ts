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

// INDIANBANK
export const INDIANBANK_ISSUER_CODE = 'INDIANBANK';
export const INDIANBANK_BRANCH_IDS: Record<string, string> = {
    qa: '241114100720608ID1BID7192720',
    sb: '241029051004379ID1BID5071880',
};
export const INDIANBANK_PROGRAM_IDS = {
    GPR_RUPAY: '240807062503290ID1ISP4352354',
    NO_KYC_NCMC: '240910132503290ID1ISP7459863',
    GC_RUPAY: '241210181002880ID1ISP7263788',
};
export const INDIANBANK_ISSUER_LOGIN_MOBILE = '919000100005';
export const INDIANBANK_ISSUER_LOGIN_OTP = '111111';

// FYP
export const FYP_ISSUER_CODE = 'FYP';
export const FYP_PROGRAM_IDS = {
    GPR_RUPAY: '240620202503290ID1ISP5432453',          // FYP GPR Card Program - Rupay
    TCC_GPR_RUPAY: '251106202503290ID1ISP5432453',      // TCC GPR Card Program - Rupay
    TCC_NON_STATIC_GIFT: '260318183803444ID1ISP5473690', // TCC Non-Static Gift card
};
export const FYP_ISSUER_PROGRAM_ID = FYP_PROGRAM_IDS.GPR_RUPAY; // Default program for org setup
export const FYP_ISSUER_LOGIN_MOBILE = '919000100007';
export const FYP_ISSUER_LOGIN_OTP = '111111';
export const FYP_CLIENT_ID = 'YT4';

export const FYP_ENABLE_NCMC_WALLET = false;
export const FYP_ONLY_NCMC = false;

// PHONEPE
export const PHONEPE_ISSUER_CODE = 'PHONEPE';
export const PHONEPE_PROGRAM_IDS = {
    GPR: '240424152503290ID1ISP1890901',
};
export const PHONEPE_ISSUER_LOGIN_MOBILE = '919000100006';
export const PHONEPE_ISSUER_LOGIN_OTP = '111111';
// PhonePe uses a different admin login (email/password) from the default platform admin
export const PHONEPE_ADMIN_EMAIL = 'sagar.joshi@card91.io';
export const PHONEPE_ADMIN_PASSWORD = 'Test@1234';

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
    INDIANBANK: {
        mobile: INDIANBANK_ISSUER_LOGIN_MOBILE,
        otp: INDIANBANK_ISSUER_LOGIN_OTP,
    },
    PHONEPE: {
        mobile: PHONEPE_ISSUER_LOGIN_MOBILE,
        otp: PHONEPE_ISSUER_LOGIN_OTP,
    },
    FYP: {
        mobile: FYP_ISSUER_LOGIN_MOBILE,
        otp: FYP_ISSUER_LOGIN_OTP,
    },
} as const;
