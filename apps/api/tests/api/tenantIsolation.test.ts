// Tenant-isolation script (assignment Task 5.1 asks for at least five checks).
// Two real businesses log in through the API; business A tries every way to reach business B's data.
import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { app, onboardedOwner } from '../helpers';
import { Customer } from '../../src/modules/customers/customer.model';

type Owner = Awaited<ReturnType<typeof onboardedOwner>>;
let A: Owner, B: Owner;
let bCustomerId: string;
const tidOf = (o: Owner) => (jwt.decode(o.accessToken) as { tid: string }).tid;

describe('tenant isolation', () => {
  beforeAll(async () => {
    A = await onboardedOwner('Store A');
    B = await onboardedOwner('Store B');
    const r = await request(app).post('/api/v1/customers').set(B.auth).send({ name: 'Ahmed', phone: '03111234567' }).expect(201);
    bCustomerId = r.body._id;
  });

  it('1. A cannot list B\'s customers', async () => {
    const r = await request(app).get('/api/v1/customers').set(A.auth).expect(200);
    expect(r.body.items.map((c: { _id: string }) => c._id)).not.toContain(bCustomerId);
  });

  it('2. A cannot read B\'s customer by id (404, not 403, so existence is not leaked)', async () => {
    await request(app).get(`/api/v1/customers/${bCustomerId}`).set(A.auth).expect(404);
  });

  it('3. A cannot update B\'s customer by id', async () => {
    await request(app).patch(`/api/v1/customers/${bCustomerId}`).set(A.auth).send({ name: 'Hacked' }).expect(404);
    const r = await request(app).get(`/api/v1/customers/${bCustomerId}`).set(B.auth).expect(200);
    expect(r.body.name).toBe('Ahmed');
  });

  it('4. a tenantId supplied in the body, query or a header is ignored', async () => {
    const r = await request(app).post('/api/v1/customers').set(A.auth).set('X-Tenant-Id', tidOf(B))
      .send({ name: 'Planted', tenantId: tidOf(B) }).expect(201);
    expect(r.body.tenantId).toBe(tidOf(A));
    const list = await request(app).get(`/api/v1/customers?tenantId=${tidOf(B)}`).set(A.auth).expect(200);
    expect(list.body.items.every((c: { tenantId: string }) => c.tenantId === tidOf(A))).toBe(true);
  });

  it('5. a query without tenant context is refused (fail closed)', async () => {
    await expect(Customer.find({}).exec()).rejects.toMatchObject({ code: 'TENANT_CONTEXT_MISSING' });
  });

  it('6. uniqueness is per tenant: A may reuse B\'s customer phone, but not its own twice', async () => {
    await request(app).post('/api/v1/customers').set(A.auth).send({ name: 'Ahmed A', phone: '03111234567' }).expect(201);
    await request(app).post('/api/v1/customers').set(A.auth).send({ name: 'Ahmed again', phone: '0311-1234567' }).expect(409);
  });

  it('7. a forged token for B signed with the wrong key is rejected', async () => {
    const forged = jwt.sign({ sub: 'x', role: 'owner', tid: tidOf(B) }, 'not-the-server-secret-not-the-server-secret', { issuer: 'awaaz-api', audience: 'awaaz-clients' });
    await request(app).get('/api/v1/customers').set('Authorization', `Bearer ${forged}`).expect(401);
  });
});
