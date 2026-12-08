import {createRouter, createWebHistory} from 'vue-router';
import {routes} from './routes';
import {sessionGuard} from './guards';
import {installBoardTransition} from './boardTransition';

export {RouteName} from './routes';

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
});

router.beforeEach(sessionGuard);
installBoardTransition(router);

export default router;
