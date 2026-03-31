import fs from 'fs';
import path from 'path';

interface DefaultValues {
    FALLBACK_CARD_ID: string;
    DEFAULT_ORG_ID: string;
    DEFAULT_CARD_PROGRAM_ID: string;
    DEFAULT_WALLET_ID: string;
    DEFAULT_NO_KYC_NCMC_CARD_PROGRAM_ID?: string;
    DEFAULT_NO_KYC_NCMC_WALLET_ID?: string;
    MIN_KYC_CARD_ID?: string;
    FULL_KYC_CARD_ID?: string;
    DEFAULT_SUB_ORG_ID?: string;
    DEFAULT_CLIENT_ID?: string;
    DEFAULT_SUB_ORG_CLIENT_ID?: string;
    /** AUSF e-collect / org VAN (when persisted by org setup tests) */
    DEFAULT_VAN_NUMBER?: string;
    /** FYP: TCC GPR card program and wallet */
    DEFAULT_TCC_GPR_CARD_PROGRAM_ID?: string;
    DEFAULT_TCC_GPR_WALLET_ID?: string;
    /** FYP: TCC Non-Static Gift card program and wallet */
    DEFAULT_TCC_GIFT_CARD_PROGRAM_ID?: string;
    DEFAULT_TCC_GIFT_WALLET_ID?: string;
    /** FYP GPR card IDs per KYC type */
    DEFAULT_FYP_GPR_MIN_KYC_CARD_ID?: string;
    DEFAULT_FYP_GPR_FULL_KYC_CARD_ID?: string;
    DEFAULT_FYP_GPR_EKYC_CARD_ID?: string;
    /** TCC GPR card IDs per KYC type */
    DEFAULT_TCC_GPR_MIN_KYC_CARD_ID?: string;
    DEFAULT_TCC_GPR_FULL_KYC_CARD_ID?: string;
    DEFAULT_TCC_GPR_EKYC_CARD_ID?: string;
}

interface DefaultsData {
    qa: DefaultValues;
    sb: DefaultValues;
    [key: string]: DefaultValues;
}

export class DefaultsManager {
    /**
     * Get the defaults file path for a specific issuer
     * @param issuer - The issuer code (ausf or csc)
     */
    private static getDefaultsPath(issuer: string = 'ausf'): string {
        return path.join(__dirname, `../constants/${issuer.toLowerCase()}/defaults.json`);
    }

    /**
     * Update specific default values for a given environment and issuer
     * @param env - The environment (qa, sb, etc.)
     * @param updates - Partial updates to apply to the defaults
     * @param issuer - The issuer code (ausf or csc), defaults to 'ausf'
     */
    static updateDefaults(env: string, updates: Partial<DefaultValues>, issuer: string = 'ausf'): void {
        try {
            const defaultsPath = this.getDefaultsPath(issuer);
            const data: DefaultsData = JSON.parse(fs.readFileSync(defaultsPath, 'utf-8'));
            const envKey = env.toLowerCase();

            if (!data[envKey]) {
                console.warn(`Environment '${envKey}' not found in ${issuer} defaults.json. Creating new entry.`);
                data[envKey] = { ...data.qa }; // Initialize with QA defaults
            }

            data[envKey] = { ...data[envKey], ...updates };
            fs.writeFileSync(defaultsPath, JSON.stringify(data, null, 2), 'utf-8');

            console.log(`Updated ${issuer.toLowerCase()} ${envKey} defaults:`, updates);
        } catch (error) {
            console.error(`Failed to update ${issuer} defaults:`, error);
        }
    }

    /**
     * Get all defaults for a specific environment and issuer
     * @param env - The environment (qa, sb, etc.)
     * @param issuer - The issuer code (ausf or csc), defaults to 'ausf'
     */
    static getDefaults(env: string, issuer: string = 'ausf'): DefaultValues {
        try {
            const defaultsPath = this.getDefaultsPath(issuer);
            const data: DefaultsData = JSON.parse(fs.readFileSync(defaultsPath, 'utf-8'));
            const envKey = env.toLowerCase();
            return data[envKey] || data.qa;
        } catch (error) {
            console.error(`Failed to read ${issuer} defaults:`, error);
            throw error;
        }
    }
}
