import { UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { getTestingModule } from '../../test/setup.js';
import { UserSpecHelper } from '../../users/tests/user-spec-helper.js';
import type { User } from '../../users/user.model.js';
import { UsersService } from '../../users/users.service.js';
import { JwtAuthGuard } from '../jwtAuth.guard.js';

describe('JwtAuthGuard', () => {
    let jwt: JwtService;
    let guard: JwtAuthGuard;
    let user: User;
    let userHelper: UserSpecHelper;
    let usersService: UsersService;

    function httpContext(authorization?: string) {
        const request: {
            headers: { authorization?: string };
            user?: User;
        } = {
            headers: authorization === undefined ? {} : { authorization },
        };
        const context = {
            switchToHttp: () => ({ getRequest: () => request }),
        } as ExecutionContext;
        return { context, request };
    }

    beforeAll(() => {
        const module = getTestingModule();
        jwt = module.get(JwtService);
        guard = module.get(JwtAuthGuard);
        usersService = module.get(UsersService);
        userHelper = new UserSpecHelper();
    });

    beforeEach(async () => {
        user = await userHelper.createUserSpec();
    });

    afterEach(async () => {
        if (user) await usersService.delete(user.id);
    });

    it.each([undefined, '', 'Basic token', 'Bearer'])(
        'rejects a missing or malformed authorization header (%s)',
        async (header) => {
            await expect(
                guard.canActivate(httpContext(header).context),
            ).rejects.toBeInstanceOf(UnauthorizedException);
        },
    );

    it('rejects invalid and expired tokens', async () => {
        const expired = await jwt.signAsync(
            { sub: user.id, type: 'access' },
            { expiresIn: -1 },
        );

        for (const token of ['invalid-token', expired]) {
            await expect(
                guard.canActivate(httpContext(`Bearer ${token}`).context),
            ).rejects.toBeInstanceOf(UnauthorizedException);
        }
    });

    it('attaches the authenticated user to the request', async () => {
        const token = await jwt.signAsync({
            sub: user.id,
            type: 'access',
        });
        const { context, request } = httpContext(`Bearer ${token}`);

        await expect(guard.canActivate(context)).resolves.toBe(true);
        expect(request.user).toMatchObject({
            id: user.id,
            email: user.email,
        });
    });

    it('rejects a refresh token even if signed with the access secret', async () => {
        const token = await jwt.signAsync({ sub: user.id, type: 'refresh' });
        await expect(
            guard.canActivate(httpContext(`Bearer ${token}`).context),
        ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('rejects an access token after the user is deleted', async () => {
        const token = await jwt.signAsync({ sub: user.id, type: 'access' });
        await usersService.delete(user.id);
        await expect(
            guard.canActivate(httpContext(`Bearer ${token}`).context),
        ).rejects.toBeInstanceOf(UnauthorizedException);
    });
});
