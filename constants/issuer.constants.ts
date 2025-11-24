export const AUSF_ISSUER_CODE = 'AUSF';
export const AUSF_ISSUER_PROGRAM_ID = '251017115503290ID1ISP5473691';
export const AUSF_ISSUER_LOGIN_MOBILE = '919000100001';
export const AUSF_ISSUER_LOGIN_OTP = '111111';

export const CSC_ISSUER_CODE = 'CSC';
export const CSC_ISSUER_PROGRAM_ID = '250918150803444ID1ISP5473690';
export const CSC_ISSUER_LOGIN_MOBILE = '919000100002';  // CSC-specific mobile
export const CSC_ISSUER_LOGIN_OTP = '111111';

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
} as const;
