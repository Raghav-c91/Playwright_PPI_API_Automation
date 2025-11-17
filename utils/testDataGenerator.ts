export class TestDataGenerator {
  static generateRandomString(length: number = 10): string {
    const characters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    let result = '';
    for (let i = 0; i < length; i++) {
      result += characters.charAt(Math.floor(Math.random() * characters.length));
    }
    return result;
  }

  static generateAlphaString(length: number = 10): string {
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    let result = '';
    for (let i = 0; i < length; i++) {
      result += letters.charAt(Math.floor(Math.random() * letters.length));
    }
    return result;
  }

  static generateRandomEmail(prefix: string = 'test', domain: string = 'mailinator.com'): string {
    const uniquePart = `${prefix}${Date.now()}${this.generateRandomString(4)}`.toLowerCase();
    return `${uniquePart}@${domain}`;
  }

  static generateRandomNumber(min: number = 1, max: number = 1000): number {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  static generateUUID(): string {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  static generateTimestamp(): number {
    return Date.now();
  }

  static generateFutureDate(daysInFuture: number = 30): string {
    const date = new Date();
    date.setDate(date.getDate() + daysInFuture);
    return date.toISOString();
  }

  static generatePastDate(daysInPast: number = 30): string {
    const date = new Date();
    date.setDate(date.getDate() - daysInPast);
    return date.toISOString();
  }

  static generateRandomDigits(length: number): string {
    let digits = '';
    for (let i = 0; i < length; i++) {
      digits += Math.floor(Math.random() * 10).toString();
    }
    return digits;
  }

  static generatePincode(): string {
    const firstDigit = Math.floor(Math.random() * 9) + 1;
    return `${firstDigit}${this.generateRandomDigits(5)}`;
  }

  static generateValidMobileNumber(): string {
    const firstDigitOptions = ['9'];
    let mobile = firstDigitOptions[Math.floor(Math.random() * firstDigitOptions.length)];
    mobile += this.generateRandomDigits(9);
    return mobile;
  }

  static generateMobileWithCountryCode(countryCode: string = '91'): string {
    const sanitizedCountryCode = countryCode.replace(/\D/g, '') || '91';
    const firstDigitOptions = ['6', '7', '8', '9'];
    const firstDigit = firstDigitOptions[Math.floor(Math.random() * firstDigitOptions.length)];
    const remainingDigits = this.generateRandomDigits(9);
    return `${sanitizedCountryCode}${firstDigit}${remainingDigits}`;
  }
  

  static generateRandomDOB(startYear: number = 1970, endYear: number = 2004): string {
    const start = new Date(startYear, 0, 1).getTime();
    const end = new Date(endYear, 11, 31).getTime();
    const dob = new Date(start + Math.random() * (end - start));
    return dob.toISOString().split('T')[0];
  }
}
