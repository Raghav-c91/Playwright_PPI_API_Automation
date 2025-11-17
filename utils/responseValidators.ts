import { expect, APIResponse } from '@playwright/test';

export class ResponseValidator {
  static async validateStatusCode(response: APIResponse, expectedStatus: number) {
    expect(response.status()).toBe(expectedStatus);
  }

  static async validateResponseTime(response: APIResponse, maxTime: number) {
    const timing = response.headers()['x-response-time'];
    if (timing) {
      const responseTime = parseInt(timing);
      expect(responseTime).toBeLessThan(maxTime);
    }
  }

  static async validateJsonSchema(response: APIResponse, schema: any) {
    const body = await response.json();
    // Add your JSON schema validation logic here
    // You can use libraries like ajv for advanced schema validation
    expect(body).toBeDefined();
  }

  static async validateResponseBody(response: APIResponse, expectedBody: any) {
    const body = await response.json();
    expect(body).toMatchObject(expectedBody);
  }

  static async validateHeader(response: APIResponse, headerName: string, expectedValue: string) {
    const headers = response.headers();
    expect(headers[headerName.toLowerCase()]).toBe(expectedValue);
  }

  static async validateContentType(response: APIResponse, expectedType: string) {
    const contentType = response.headers()['content-type'];
    expect(contentType).toContain(expectedType);
  }

  static async validateArrayLength(response: APIResponse, expectedLength: number) {
    const body = await response.json();
    expect(Array.isArray(body)).toBeTruthy();
    expect(body.length).toBe(expectedLength);
  }

  static async validatePropertyExists(response: APIResponse, propertyPath: string) {
    const body = await response.json();
    const properties = propertyPath.split('.');
    let current = body;
    
    for (const prop of properties) {
      expect(current).toHaveProperty(prop);
      current = current[prop];
    }
  }

  static async validatePropertyType(response: APIResponse, propertyName: string, expectedType: string) {
    const body = await response.json();
    expect(typeof body[propertyName]).toBe(expectedType);
  }
}
