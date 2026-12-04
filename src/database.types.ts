export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: '17.1'
  }
  public: {
    Tables: {
      corporate_actions: {
        Row: {
          effective_on: string
          instrument_id: string
          source: string
          split_denominator: number
          split_numerator: number
        }
        ComputedFields: never
        Insert: {
          effective_on: string
          instrument_id: string
          source: string
          split_denominator: number
          split_numerator: number
        }
        Update: {
          effective_on?: string
          instrument_id?: string
          source?: string
          split_denominator?: number
          split_numerator?: number
        }
        Relationships: [
          {
            foreignKeyName: 'corporate_actions_instrument_id_fkey'
            columns: ['instrument_id']
            isOneToOne: false
            referencedRelation: 'instruments'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'corporate_actions_instrument_id_fkey'
            columns: ['instrument_id']
            isOneToOne: false
            referencedRelation: 'market_assets'
            referencedColumns: ['id']
          },
        ]
      }
      daily_prices: {
        Row: {
          close: number
          collected_at: string
          distribution_code: string | null
          instrument_id: string
          previous_close: number | null
          session_date: string
          source: string
          volume: number
        }
        ComputedFields: never
        Insert: {
          close: number
          collected_at?: string
          distribution_code?: string | null
          instrument_id: string
          previous_close?: number | null
          session_date: string
          source: string
          volume: number
        }
        Update: {
          close?: number
          collected_at?: string
          distribution_code?: string | null
          instrument_id?: string
          previous_close?: number | null
          session_date?: string
          source?: string
          volume?: number
        }
        Relationships: [
          {
            foreignKeyName: 'daily_prices_instrument_id_fkey'
            columns: ['instrument_id']
            isOneToOne: false
            referencedRelation: 'instruments'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'daily_prices_instrument_id_fkey'
            columns: ['instrument_id']
            isOneToOne: false
            referencedRelation: 'market_assets'
            referencedColumns: ['id']
          },
        ]
      }
      fundamental_observations: {
        Row: {
          collected_at: string
          id: number
          instrument_id: string | null
          issuer_id: string | null
          metric: string
          period_end: string
          period_type: string
          source: string
          source_url: string | null
          value: number
        }
        ComputedFields: never
        Insert: {
          collected_at?: string
          id?: never
          instrument_id?: string | null
          issuer_id?: string | null
          metric: string
          period_end: string
          period_type: string
          source: string
          source_url?: string | null
          value: number
        }
        Update: {
          collected_at?: string
          id?: never
          instrument_id?: string | null
          issuer_id?: string | null
          metric?: string
          period_end?: string
          period_type?: string
          source?: string
          source_url?: string | null
          value?: number
        }
        Relationships: [
          {
            foreignKeyName: 'fundamental_observations_instrument_id_fkey'
            columns: ['instrument_id']
            isOneToOne: false
            referencedRelation: 'instruments'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'fundamental_observations_instrument_id_fkey'
            columns: ['instrument_id']
            isOneToOne: false
            referencedRelation: 'market_assets'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'fundamental_observations_issuer_id_fkey'
            columns: ['issuer_id']
            isOneToOne: false
            referencedRelation: 'issuers'
            referencedColumns: ['id']
          },
        ]
      }
      instrument_symbols: {
        Row: {
          instrument_id: string
          symbol: string
          valid_from: string
          valid_to: string | null
        }
        ComputedFields: never
        Insert: {
          instrument_id: string
          symbol: string
          valid_from: string
          valid_to?: string | null
        }
        Update: {
          instrument_id?: string
          symbol?: string
          valid_from?: string
          valid_to?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'instrument_symbols_instrument_id_fkey'
            columns: ['instrument_id']
            isOneToOne: false
            referencedRelation: 'instruments'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'instrument_symbols_instrument_id_fkey'
            columns: ['instrument_id']
            isOneToOne: false
            referencedRelation: 'market_assets'
            referencedColumns: ['id']
          },
        ]
      }
      instruments: {
        Row: {
          active: boolean
          benchmark: string | null
          catalog_session: string | null
          currency: string
          exchange: string
          id: string
          isin: string | null
          issuer_id: string | null
          kind: string
          name: string
          sector: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          benchmark?: string | null
          catalog_session?: string | null
          currency?: string
          exchange?: string
          id?: string
          isin?: string | null
          issuer_id?: string | null
          kind: string
          name: string
          sector?: string | null
        }
        Update: {
          active?: boolean
          benchmark?: string | null
          catalog_session?: string | null
          currency?: string
          exchange?: string
          id?: string
          isin?: string | null
          issuer_id?: string | null
          kind?: string
          name?: string
          sector?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'instruments_issuer_id_fkey'
            columns: ['issuer_id']
            isOneToOne: false
            referencedRelation: 'issuers'
            referencedColumns: ['id']
          },
        ]
      }
      issuers: {
        Row: {
          cvm_id: string | null
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          cvm_id?: string | null
          id?: string
          name: string
        }
        Update: {
          cvm_id?: string | null
          id?: string
          name?: string
        }
        Relationships: []
      }
      portfolio_entries: {
        Row: {
          cash_amount: number | null
          created_at: string
          entry_date: string
          entry_type: string
          fees: number
          id: string
          instrument_id: string
          portfolio_id: string
          quantity: number | null
          unit_price: number | null
        }
        ComputedFields: never
        Insert: {
          cash_amount?: number | null
          created_at?: string
          entry_date: string
          entry_type: string
          fees?: number
          id?: string
          instrument_id: string
          portfolio_id: string
          quantity?: number | null
          unit_price?: number | null
        }
        Update: {
          cash_amount?: number | null
          created_at?: string
          entry_date?: string
          entry_type?: string
          fees?: number
          id?: string
          instrument_id?: string
          portfolio_id?: string
          quantity?: number | null
          unit_price?: number | null
        }
        Relationships: [
          {
            foreignKeyName: 'portfolio_entries_instrument_id_fkey'
            columns: ['instrument_id']
            isOneToOne: false
            referencedRelation: 'instruments'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'portfolio_entries_instrument_id_fkey'
            columns: ['instrument_id']
            isOneToOne: false
            referencedRelation: 'market_assets'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'portfolio_entries_portfolio_id_fkey'
            columns: ['portfolio_id']
            isOneToOne: false
            referencedRelation: 'portfolios'
            referencedColumns: ['id']
          },
        ]
      }
      portfolios: {
        Row: {
          created_at: string
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          user_id?: string
        }
        Relationships: []
      }
      watchlist_items: {
        Row: {
          created_at: string
          instrument_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          instrument_id: string
          user_id?: string
        }
        Update: {
          created_at?: string
          instrument_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'watchlist_items_instrument_id_fkey'
            columns: ['instrument_id']
            isOneToOne: false
            referencedRelation: 'instruments'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'watchlist_items_instrument_id_fkey'
            columns: ['instrument_id']
            isOneToOne: false
            referencedRelation: 'market_assets'
            referencedColumns: ['id']
          },
        ]
      }
    }
    Views: {
      market_assets: {
        Row: {
          active: boolean | null
          benchmark: string | null
          change_pct: number | null
          close: number | null
          currency: string | null
          id: string | null
          is_latest_session: boolean | null
          issuer_id: string | null
          kind: string | null
          name: string | null
          sector: string | null
          session_date: string | null
          source: string | null
          symbol: string | null
          volume: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: 'instruments_issuer_id_fkey'
            columns: ['issuer_id']
            isOneToOne: false
            referencedRelation: 'issuers'
            referencedColumns: ['id']
          },
        ]
      }
    }
    Functions: {
      ingest_daily_prices: {
        Args: { feed_source: string; prices: Json; session_day: string }
        Returns: number
      }
      portfolio_history: {
        Args: { end_month: string }
        Returns: {
          month: string
          cost: number
          market_value: number | null
          open_positions: number
          priced_positions: number
          stale_positions: number
        }[]
      }
      portfolio_income: {
        Args: { period_start: string; period_end: string }
        Returns: {
          total: number
          recent: number
          months: { month: string; amount: number }[]
          assets: { instrument_id: string; amount: number }[]
        }
      }
      portfolio_positions: {
        Args: Record<PropertyKey, never>
        Returns: {
          cost: string
          income: string
          instrument_id: string
          quantity: string
          realized: string
        }[]
      }
      save_portfolio_entry: {
        Args: {
          asset_id: string
          charges: string
          entry_id: string
          income_value: string
          kind: string
          price: string
          remove_entry?: boolean
          trade_date: string
          units: string
        }
        Returns: string
      }
      sync_b3_catalog: {
        Args: { listings: Json; snapshot_day: string }
        Returns: Json
      }
      sync_b3_prices: {
        Args: { prices: Json; session_day: string }
        Returns: number
      }
      sync_brapi_catalog: {
        Args: { listings: Json; snapshot_day: string }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, 'public'>]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    ? (DefaultSchema['Tables'] & DefaultSchema['Views'])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema['Enums'] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums']
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums'][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema['Enums']
    ? DefaultSchema['Enums'][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema['CompositeTypes'] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes']
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes'][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema['CompositeTypes']
    ? DefaultSchema['CompositeTypes'][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
