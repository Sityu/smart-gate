export const mockGate = {
  id: 'main' as const,
  device: 'mock' as const,
  simulated: true,
  permissions: ['read', 'control'],
  capabilities: { fullOpening: true, stop: true, partialOpening: true },
};
