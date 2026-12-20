import {
  defineWebApplication,
  Extension,
  AppMenuItemExtension,
  AppNavigationItem
} from '@opencloud-eu/web-pkg'
import { urlJoin } from '@opencloud-eu/web-client'
import '@opencloud-eu/extension-sdk/tailwind.css'
import './styles/destructive.css'
import { RouteRecordRaw } from 'vue-router'
import { computed } from 'vue'
import { useGettext } from 'vue3-gettext'
import { APP_ID } from './config'
import { useCRM } from './composables/useCRM'
import translations from '../l10n/translations.json'
import { lazyView, clearReloadFlag } from './utils/lazy-view'
import { startUpdateChecks } from './composables/useUpdateAvailable'

export default defineWebApplication({
  setup() {
    const { $gettext } = useGettext()
    const crm = useCRM()

    // The app is running, so whatever went wrong before the last reload is
    // over: give the next deploy its own reload rather than leaving the flag
    // spent for the life of the tab.
    clearReloadFlag()

    // Asking the server now and then what it is serving, so that a deploy is a
    // banner the user can act on instead of a view that fails to mount.
    startUpdateChecks()

    const appInfo = {
      id: APP_ID,
      name: $gettext('Contacts'),
      icon: 'contacts-book',
      color: '#0063BE'
    }

    const routes: RouteRecordRaw[] = [
      {
        path: '/',
        redirect: { name: 'contacts-list' }
      },
      {
        path: '/list',
        name: 'contacts-list',
        component: lazyView(() => import('./views/ContactsView.vue')),
        meta: {
          authContext: 'user',
          title: $gettext('Contacts')
        }
      },
      {
        path: '/home',
        name: 'contacts-home',
        component: lazyView(() => import('./views/HomeView.vue')),
        meta: { authContext: 'user', title: $gettext('Dashboard') }
      },
      {
        path: '/reminders',
        name: 'contacts-reminders',
        component: lazyView(() => import('./views/RemindersView.vue')),
        meta: { authContext: 'user', title: $gettext('Reminders') }
      },
      {
        path: '/pets',
        name: 'contacts-pets',
        component: lazyView(() => import('./views/PetsView.vue')),
        meta: { authContext: 'user', title: $gettext('Pets') }
      },
      {
        path: '/groups',
        name: 'contacts-groups',
        component: lazyView(() => import('./views/GroupsView.vue')),
        meta: { authContext: 'user', title: $gettext('Groups') }
      },
      {
        path: '/settings',
        name: 'contacts-settings',
        component: lazyView(() => import('./views/SettingsView.vue')),
        meta: { authContext: 'user', title: $gettext('Settings') }
      },
      {
        path: '/journal',
        name: 'contacts-journal',
        component: lazyView(() => import('./views/JournalView.vue')),
        meta: {
          authContext: 'user',
          title: $gettext('Journal')
        }
      },
      {
        path: '/contact/:uid',
        name: 'contact-detail',
        component: lazyView(() => import('./views/ContactDetailView.vue')),
        meta: {
          authContext: 'user',
          title: $gettext('Contact')
        }
      }
    ]

    const extensions = () => {
      return computed<Extension[]>(() => {
        const menuItems: AppMenuItemExtension[] = [
          {
            id: `app.${appInfo.id}.menuItem`,
            type: 'appMenuItem',
            label: () => appInfo.name,
            color: appInfo.color,
            icon: appInfo.icon,
            path: urlJoin(appInfo.id, 'list')
          }
        ]
        return [...menuItems]
      })
    }

    // The order follows Monica: the address book's own pages, then people,
    // then settings. The relationship pages only show once the module has
    // answered and the user has not switched it off, so a plain address book
    // shows "All contacts", "Groups" and "Settings" and nothing else.
    const crmOnly = () => crm.enabled.value
    const navItems: AppNavigationItem[] = [
      {
        name: () => $gettext('Dashboard'),
        icon: 'dashboard-3',
        route: { path: `/${appInfo.id}/home` },
        isVisible: crmOnly
      },
      {
        name: () => $gettext('Reminders'),
        icon: 'notification-3',
        route: { path: `/${appInfo.id}/reminders` },
        isVisible: crmOnly
      },
      {
        name: () => $gettext('All contacts'),
        icon: 'contacts-book',
        route: { path: `/${appInfo.id}/list` },
        // Matched by path prefix: the runtime namespaces route names with the
        // app ID, and the detail route can't be resolved by name without a uid.
        activeFor: [{ path: `/${appInfo.id}/contact` }]
      },
      {
        name: () => $gettext('Pets'),
        icon: 'bear-smile',
        route: { path: `/${appInfo.id}/pets` },
        isVisible: () => crm.enabled.value && crm.modules.value.pets
      },
      {
        name: () => $gettext('Groups'),
        icon: 'group',
        route: { path: `/${appInfo.id}/groups` }
      },
      {
        // The journal belongs to the address book and most of its entries
        // mention nobody, so it is a place of its own rather than a tab on
        // somebody's card.
        name: () => $gettext('Journal'),
        icon: 'book-2',
        route: { path: `/${appInfo.id}/journal` },
        isVisible: crmOnly
      },
      {
        name: () => $gettext('Settings'),
        icon: 'settings-3',
        route: { path: `/${appInfo.id}/settings` }
      }
    ]

    return {
      appInfo,
      routes,
      navItems,
      translations,
      extensions: extensions()
    }
  }
})
