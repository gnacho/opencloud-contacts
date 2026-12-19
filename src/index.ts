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

export default defineWebApplication({
  setup() {
    const { $gettext } = useGettext()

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
        component: () => import('./views/ContactsView.vue'),
        meta: {
          authContext: 'user',
          title: $gettext('Contacts')
        }
      },
      {
        path: '/journal',
        name: 'contacts-journal',
        component: () => import('./views/JournalView.vue'),
        meta: {
          authContext: 'user',
          title: $gettext('Journal')
        }
      },
      {
        path: '/settings',
        name: 'contacts-settings',
        component: () => import('./views/SettingsView.vue'),
        meta: {
          authContext: 'user',
          title: $gettext('Settings')
        }
      },
      {
        path: '/contact/:uid',
        name: 'contact-detail',
        component: () => import('./views/ContactDetailView.vue'),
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
