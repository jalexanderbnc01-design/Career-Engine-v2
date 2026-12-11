import type { ServiceDescriptor } from '../types';

export class CoreServiceRegistry {
  private services = new Map<string, { descriptor: ServiceDescriptor; instance: unknown }>();

  register<T>(
    descriptor: Omit<ServiceDescriptor, 'registeredAt'>,
    instance: T
  ): T {
    this.services.set(descriptor.id, {
      descriptor: {
        ...descriptor,
        registeredAt: new Date().toISOString(),
      },
      instance,
    });
    return instance;
  }

  get<T>(id: string): T | undefined {
    return this.services.get(id)?.instance as T | undefined;
  }

  setStatus(id: string, status: ServiceDescriptor['status'], notes?: string): void {
    const entry = this.services.get(id);
    if (!entry) return;
    entry.descriptor = {
      ...entry.descriptor,
      status,
      ...(notes ? { notes } : {}),
    };
  }

  list(): ServiceDescriptor[] {
    return Array.from(this.services.values()).map((entry) => ({ ...entry.descriptor }));
  }
}
