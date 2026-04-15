import { APIRequestContext, APIResponse } from '@playwright/test';

export class ApiClient {
  constructor(private request: APIRequestContext) {}

  async get(endpoint: string, options?: Parameters<APIRequestContext['get']>[1]): Promise<APIResponse> {
    return await this.request.get(endpoint, options);
  }

  async post(endpoint: string, data: unknown, options?: Parameters<APIRequestContext['post']>[1]): Promise<APIResponse> {
    const { headers, ...restOptions } = options || {};
    const postOptions: Parameters<APIRequestContext['post']>[1] = {
      ...restOptions,
      headers: {
        ...headers,
      },
    };

    if (data !== undefined) {
      postOptions.data = data;
    }

    return await this.request.post(endpoint, postOptions);
  }

  async put(endpoint: string, data: unknown, options?: Parameters<APIRequestContext['put']>[1]): Promise<APIResponse> {
    return await this.request.put(endpoint, {
      data,
      ...(options || {}),
    });
  }

  async patch(endpoint: string, data: unknown, options?: Parameters<APIRequestContext['patch']>[1]): Promise<APIResponse> {
    return await this.request.patch(endpoint, {
      data,
      ...(options || {}),
    });
  }

  async delete(endpoint: string, options?: Parameters<APIRequestContext['delete']>[1]): Promise<APIResponse> {
    return await this.request.delete(endpoint, options);
  }
}
