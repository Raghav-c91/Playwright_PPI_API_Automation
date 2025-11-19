import fs from 'fs';
import path from 'path';

interface DefaultValues {
    FALLBACK_CARD_ID: string;
    DEFAULT_ORG_ID: string;
    DEFAULT_CARD_PROGRAM_ID: string;
    DEFAULT_WALLET_ID: string;
}

interface DefaultsData {
    qa: DefaultValues;
    sb: DefaultValues;
    [key: string]: DefaultValues;
}

export class DefaultsManager {
    private static defaultsPath = path.join(__dirname, '../constants/defaults.json');

    /**
     * Update specific default values for a given environment
     * @param env - The environment (qa, sb, etc.)
     * @param updates - Partial updates to apply to the defaults
     */
    static updateDefaults(env: string, updates: Partial<DefaultValues>): void {
        try {
            const data: DefaultsData = JSON.parse(fs.readFileSync(this.defaultsPath, 'utf-8'));
            const envKey = env.toLowerCase();

            if (!data[envKey]) {
                console.warn(`Environment '${envKey}' not found in defaults.json. Creating new entry.`);
                data[envKey] = { ...data.qa }; // Initialize with QA defaults
            }

            data[envKey] = { ...data[envKey], ...updates };
            fs.writeFileSync(this.defaultsPath, JSON.stringify(data, null, 2), 'utf-8');

            console.log(`Updated ${envKey} defaults:`, updates);
        } catch (error) {
            console.error('Failed to update defaults:', error);
        }
    }

    /**
     * Get all defaults for a specific environment
     * @param env - The environment (qa, sb, etc.)
     */
    static getDefaults(env: string): DefaultValues {
        try {
            const data: DefaultsData = JSON.parse(fs.readFileSync(this.defaultsPath, 'utf-8'));
            const envKey = env.toLowerCase();
            return data[envKey] || data.qa;
        } catch (error) {
            console.error('Failed to read defaults:', error);
            throw error;
        }
    }
}
