import { FastifyPluginAsync } from 'fastify';

export const sampleStoreRoutes: FastifyPluginAsync = async (app) => {
  // In-memory demo state
  const registeredUsers = new Map<string, any>();
  const carts = new Map<string, any>();
  const orders = new Map<string, any>();

  const sampleProducts = [
    { id: 1, title: 'Wireless Noise-Canceling Headphones', price: 99.99, category: 'Electronics', stock: 15 },
    { id: 2, title: 'Mechanical Gaming Keyboard', price: 79.50, category: 'Electronics', stock: 8 },
    { id: 3, title: 'Ergonomic Office Chair', price: 189.00, category: 'Furniture', stock: 5 },
    { id: 4, title: 'Organic Arabica Coffee Beans (1kg)', price: 24.00, category: 'Groceries', stock: 40 },
  ];

  // ── 0. OpenAPI 3.0 Specification ──
  app.get('/openapi.json', async (_req, reply) => {
    return reply.send({
      openapi: '3.0.0',
      info: {
        title: 'Qawire Live E-Commerce Store API',
        version: '1.0.0',
        description: 'Live interactive e-commerce API for testing discovery, validation probing, and business flow DAGs.',
      },
      servers: [{ url: 'http://localhost:4700/api/store' }],
      paths: {
        '/auth/register': {
          post: {
            summary: 'Register new user account',
            tags: ['Auth'],
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['username', 'email', 'password'],
                    properties: {
                      username: { type: 'string', minLength: 3, maxLength: 20 },
                      email: { type: 'string', format: 'email' },
                      password: { type: 'string', minLength: 8 },
                    },
                  },
                },
              },
            },
            responses: {
              '201': { description: 'User registered successfully' },
              '400': { description: 'Validation error: missing or invalid fields' },
            },
          },
        },
        '/auth/login': {
          post: {
            summary: 'Authenticate and receive session token',
            tags: ['Auth'],
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['email', 'password'],
                    properties: {
                      email: { type: 'string', format: 'email' },
                      password: { type: 'string' },
                    },
                  },
                },
              },
            },
            responses: {
              '200': { description: 'Authentication successful, token returned' },
              '400': { description: 'Missing credentials' },
              '401': { description: 'Invalid email or password' },
            },
          },
        },
        '/products': {
          get: {
            summary: 'List available products with prices and inventory',
            tags: ['Products'],
            responses: {
              '200': { description: 'Products catalog returned' },
            },
          },
        },
        '/cart': {
          post: {
            summary: 'Add item to shopping cart',
            tags: ['Cart'],
            security: [{ bearerAuth: [] }],
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['productId', 'quantity'],
                    properties: {
                      productId: { type: 'integer', minimum: 1 },
                      quantity: { type: 'integer', minimum: 1, maximum: 50 },
                    },
                  },
                },
              },
            },
            responses: {
              '201': { description: 'Item added to cart' },
              '400': { description: 'Invalid quantity or missing productId' },
              '401': { description: 'Unauthorized: missing Bearer token' },
            },
          },
        },
        '/checkout': {
          post: {
            summary: 'Confirm order and process transaction',
            tags: ['Orders'],
            security: [{ bearerAuth: [] }],
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['shippingAddress'],
                    properties: {
                      shippingAddress: { type: 'string', minLength: 10 },
                    },
                  },
                },
              },
            },
            responses: {
              '201': { description: 'Order successfully placed' },
              '400': { description: 'Missing shipping address' },
              '401': { description: 'Unauthorized' },
            },
          },
        },
      },
    });
  });

  // ── 1. Register ──
  app.post('/auth/register', async (req, reply) => {
    const { username, email, password } = (req.body as any) || {};

    if (!username) {
      return reply.status(400).send({ success: false, error: 'Validation Error', message: 'username is required' });
    }
    if (typeof username !== 'string' || username.length < 3) {
      return reply.status(400).send({ success: false, error: 'Validation Error', message: 'username must be at least 3 characters' });
    }
    if (!email) {
      return reply.status(400).send({ success: false, error: 'Validation Error', message: 'email is required' });
    }
    if (!email.includes('@') || !email.includes('.')) {
      return reply.status(400).send({ success: false, error: 'Validation Error', message: 'email must be a valid email address' });
    }
    if (!password) {
      return reply.status(400).send({ success: false, error: 'Validation Error', message: 'password is required' });
    }
    if (typeof password !== 'string' || password.length < 8) {
      return reply.status(400).send({ success: false, error: 'Validation Error', message: 'password must have at least 8 characters' });
    }

    const userId = `usr_${Date.now().toString(36)}`;
    const token = `qawire_tok_${Buffer.from(email).toString('base64')}`;

    registeredUsers.set(email.toLowerCase(), { id: userId, username, email, password, token });

    return reply.status(201).send({
      success: true,
      data: {
        id: userId,
        username,
        email,
        token,
        message: 'Account registered successfully',
      },
    });
  });

  // ── 2. Login ──
  app.post('/auth/login', async (req, reply) => {
    const { email, password } = (req.body as any) || {};

    if (!email) {
      return reply.status(400).send({ success: false, error: 'Validation Error', message: 'email is required' });
    }
    if (typeof email !== 'string' || !email.includes('@') || !email.includes('.')) {
      return reply.status(400).send({ success: false, error: 'Validation Error', message: 'email must be a valid email format' });
    }
    if (!password) {
      return reply.status(400).send({ success: false, error: 'Validation Error', message: 'password is required' });
    }

    const token = `qawire_tok_${Buffer.from(email).toString('base64')}`;
    return reply.send({
      success: true,
      data: {
        token,
        tokenType: 'Bearer',
        user: { email },
      },
    });
  });

  // ── 3. List Products ──
  app.get('/products', async (_req, reply) => {
    return reply.send({
      success: true,
      data: sampleProducts,
      total: sampleProducts.length,
    });
  });

  // ── 4. Add to Cart (Requires Bearer Auth) ──
  app.post('/cart', async (req, reply) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return reply.status(401).send({
        success: false,
        error: 'Unauthorized',
        message: 'Missing or invalid Authorization Bearer token',
      });
    }

    const { productId, quantity } = (req.body as any) || {};
    if (productId === undefined) {
      return reply.status(400).send({ success: false, error: 'Validation Error', message: 'productId is required' });
    }
    if (typeof productId !== 'number') {
      return reply.status(400).send({ success: false, error: 'Validation Error', message: 'productId must be a numeric integer' });
    }
    if (quantity === undefined) {
      return reply.status(400).send({ success: false, error: 'Validation Error', message: 'quantity is required' });
    }
    if (typeof quantity !== 'number' || quantity < 1) {
      return reply.status(400).send({ success: false, error: 'Validation Error', message: 'quantity must be >= 1' });
    }

    const cartId = `cart_${Date.now().toString(36)}`;
    carts.set(cartId, { productId, quantity, createdAt: new Date().toISOString() });

    return reply.status(201).send({
      success: true,
      data: {
        cartId,
        productId,
        quantity,
        status: 'item_added',
      },
    });
  });

  // ── 5. Checkout (Requires Bearer Auth) ──
  app.post('/checkout', async (req, reply) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return reply.status(401).send({
        success: false,
        error: 'Unauthorized',
        message: 'Missing or invalid Authorization Bearer token',
      });
    }

    const { shippingAddress } = (req.body as any) || {};
    if (!shippingAddress) {
      return reply.status(400).send({ success: false, error: 'Validation Error', message: 'shippingAddress is required' });
    }
    if (typeof shippingAddress !== 'string' || shippingAddress.length < 10) {
      return reply.status(400).send({ success: false, error: 'Validation Error', message: 'shippingAddress must have at least 10 characters' });
    }

    const orderId = `ord_${Date.now().toString(36)}`;
    orders.set(orderId, { shippingAddress, status: 'confirmed' });

    return reply.status(201).send({
      success: true,
      data: {
        orderId,
        status: 'confirmed',
        message: 'Order placed successfully',
      },
    });
  });
};
