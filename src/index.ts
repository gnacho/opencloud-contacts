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
import translations from '../l10n/translations.json'
import { lazyView, clearReloadFlag } from './utils/lazy-view'
import { startUpdateChecks } from './composables/useUpdateAvailable'

export default defineWebApplication({
  setup() {
    const { $gettext } = useGettext()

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
        path: '/journal',
        name: 'contacts-journal',
        component: lazyView(() => import('./views/JournalView.vue')),
        meta: {
          authContext: 'user',
          title: $gettext('Journal')
        }
      },
      {
        path: '/settings',
        name: 'contacts-settings',
        component: lazyView(() => import('./views/SettingsView.vue')),
        meta: {
          authContext: 'user',
          title: $gettext('Settings')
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

    const navItems: AppNavigationItem[] = [
      {
        name: () => $gettext('All contacts'),
        icon: 'contacts-book',
        route: { path: `/${appInfo.id}/list` },
        // Matched by path prefix: the runtime namespaces route names with the
        // app ID, and the detail route can't be resolved by name without a uid.
        activeFor: [{ path: `/${appInfo.id}/contact` }]
      },
      {
        // The journal belongs to the address book and most of its entries
        // mention nobody, so it is a place of its own rather than a tab on
        // somebody's card.
        name: () => $gettext('Journal'),
        icon: 'book-2',
        route: { path: `/${appInfo.id}/journal` }
      },
      {
        // The one setting here decides whether the server delivers reminders at
        // all, and it belongs to the person rather than to a book or a contact,
        // so it has nowhere to live on a contact pane.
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
