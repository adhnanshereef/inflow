import { Injectable } from '@angular/core';

export interface KeyValuePair {
  key: string;
  value: string;
}

export type EnvironmentVariable = KeyValuePair;

export interface ApiRequest {
  id: string;
  name: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';
  url: string;
  queryParams: KeyValuePair[];
  headers: KeyValuePair[];
  body: string;
  contentType: string;
  updatedAt: string;
}

export interface ApiEnvironment {
  id: string;
  name: string;
  variables: EnvironmentVariable[];
}

export interface RequestHistoryEntry {
  id: string;
  method: ApiRequest['method'];
  url: string;
  status: number;
  duration: number;
  createdAt: string;
}

type StoreName = 'requests' | 'history' | 'environments' | 'settings';

@Injectable({ providedIn: 'root' })
export class WorkspaceStore {
  private readonly databaseName = 'inflow-workspace';
  private readonly databaseVersion = 1;
  private database?: Promise<IDBDatabase>;

  getRequests(): Promise<ApiRequest[]> {
    return this.getAll<ApiRequest>('requests');
  }

  saveRequest(request: ApiRequest): Promise<void> {
    return this.put('requests', request);
  }

  deleteRequest(id: string): Promise<void> {
    return this.delete('requests', id);
  }

  getHistory(): Promise<RequestHistoryEntry[]> {
    return this.getAll<RequestHistoryEntry>('history');
  }

  async addHistory(entry: RequestHistoryEntry): Promise<void> {
    const database = await this.openDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction('history', 'readwrite');
      const store = transaction.objectStore('history');
      store.put(entry);
      const records = store.getAll();
      records.onsuccess = () => {
        const sorted = (records.result as RequestHistoryEntry[])
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        sorted.slice(50).forEach(({ id }) => store.delete(id));
      };
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('History could not be saved.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('History save was cancelled.'));
    });
  }

  async clearHistory(): Promise<void> {
    const database = await this.openDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction('history', 'readwrite');
      transaction.objectStore('history').clear();
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('History could not be cleared.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('History clear was cancelled.'));
    });
  }

  getEnvironments(): Promise<ApiEnvironment[]> {
    return this.getAll<ApiEnvironment>('environments');
  }

  saveEnvironment(environment: ApiEnvironment): Promise<void> {
    return this.put('environments', environment);
  }

  deleteEnvironment(id: string): Promise<void> {
    return this.delete('environments', id);
  }

  async getSetting(key: string): Promise<string | undefined> {
    const database = await this.openDatabase();
    return new Promise((resolve, reject) => {
      const request = database.transaction('settings', 'readonly')
        .objectStore('settings')
        .get(key);
      request.onsuccess = () => resolve(request.result?.value as string | undefined);
      request.onerror = () => reject(request.error ?? new Error('Workspace setting could not be read.'));
    });
  }

  setSetting(key: string, value: string): Promise<void> {
    return this.put('settings', { key, value });
  }

  private async getAll<T>(storeName: StoreName): Promise<T[]> {
    const database = await this.openDatabase();
    return new Promise((resolve, reject) => {
      const request = database.transaction(storeName, 'readonly')
        .objectStore(storeName)
        .getAll();
      request.onsuccess = () => resolve(request.result as T[]);
      request.onerror = () => reject(request.error ?? new Error('Workspace data could not be read.'));
    });
  }

  private async put(
    storeName: StoreName,
    value: object,
  ): Promise<void> {
    const database = await this.openDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(storeName, 'readwrite');
      transaction.objectStore(storeName).put(value);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('Workspace data could not be saved.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Workspace save was cancelled.'));
    });
  }

  private async delete(storeName: StoreName, key: IDBValidKey): Promise<void> {
    const database = await this.openDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(storeName, 'readwrite');
      transaction.objectStore(storeName).delete(key);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('Workspace item could not be deleted.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Workspace delete was cancelled.'));
    });
  }

  private openDatabase(): Promise<IDBDatabase> {
    if (!this.database) {
      this.database = new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') {
          reject(new Error('IndexedDB is not available in this browser.'));
          return;
        }
        const request = indexedDB.open(this.databaseName, this.databaseVersion);
        request.onupgradeneeded = () => {
          const database = request.result;
          if (!database.objectStoreNames.contains('requests')) {
            database.createObjectStore('requests', { keyPath: 'id' });
          }
          if (!database.objectStoreNames.contains('history')) {
            database.createObjectStore('history', { keyPath: 'id' });
          }
          if (!database.objectStoreNames.contains('environments')) {
            database.createObjectStore('environments', { keyPath: 'id' });
          }
          if (!database.objectStoreNames.contains('settings')) {
            database.createObjectStore('settings', { keyPath: 'key' });
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('Local workspace could not be opened.'));
        request.onblocked = () => reject(new Error('Close other Inflow tabs to upgrade local storage.'));
      });
    }
    return this.database;
  }
}
