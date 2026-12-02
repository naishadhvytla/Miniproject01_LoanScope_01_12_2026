
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "application_status_history": {
                  Row: {
                    "actor": string | null,"application_id": string,"created_at": string,"from_status": string | null,"id": string,"note": string | null,"to_status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor"?: string | null,"application_id": string,"created_at"?: string,"from_status"?: string | null,"id"?: string,"note"?: string | null,"to_status": string,"updated_at"?: string
                  }
                  Update: {
                    "actor"?: string | null,"application_id"?: string,"created_at"?: string,"from_status"?: string | null,"id"?: string,"note"?: string | null,"to_status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "application_status_history_actor_fkey"
      columns: ["actor"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "application_status_history_application_id_fkey"
      columns: ["application_id"]
isOneToOne: false
      referencedRelation: "loan_applications"
      referencedColumns: ["id"]
    }
                  ]
                },"audit_logs": {
                  Row: {
                    "action": string,"actor_id": string | null,"created_at": string,"diff": NonNullable<Json>,"entity": string,"entity_id": string | null,"id": string,"ip": unknown,"updated_at": string,"user_agent": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"created_at"?: string,"diff"?: NonNullable<Json>,"entity": string,"entity_id"?: string | null,"id"?: string,"ip"?: unknown,"updated_at"?: string,"user_agent"?: string | null
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"created_at"?: string,"diff"?: NonNullable<Json>,"entity"?: string,"entity_id"?: string | null,"id"?: string,"ip"?: unknown,"updated_at"?: string,"user_agent"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "audit_logs_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"chat_messages": {
                  Row: {
                    "content": string,"created_at": string,"id": string,"role": string,"session_id": string,"sources": NonNullable<Json>,"tool_calls": NonNullable<Json>,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "content": string,"created_at"?: string,"id"?: string,"role": string,"session_id": string,"sources"?: NonNullable<Json>,"tool_calls"?: NonNullable<Json>,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "content"?: string,"created_at"?: string,"id"?: string,"role"?: string,"session_id"?: string,"sources"?: NonNullable<Json>,"tool_calls"?: NonNullable<Json>,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "chat_messages_session_id_fkey"
      columns: ["session_id"]
isOneToOne: false
      referencedRelation: "chat_sessions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "chat_messages_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"chat_sessions": {
                  Row: {
                    "created_at": string,"id": string,"language": string,"title": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"language"?: string,"title"?: string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"language"?: string,"title"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "chat_sessions_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"consents": {
                  Row: {
                    "created_at": string,"granted": boolean,"granted_at": string | null,"id": string,"revoked_at": string | null,"type": string,"updated_at": string,"user_id": string,"version": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"granted": boolean,"granted_at"?: string | null,"id"?: string,"revoked_at"?: string | null,"type": string,"updated_at"?: string,"user_id": string,"version": string
                  }
                  Update: {
                    "created_at"?: string,"granted"?: boolean,"granted_at"?: string | null,"id"?: string,"revoked_at"?: string | null,"type"?: string,"updated_at"?: string,"user_id"?: string,"version"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "consents_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"credit_accounts": {
                  Row: {
                    "account_number_masked": string | null,"balance": number | null,"closed_on": string | null,"created_at": string,"credit_limit": number | null,"dpd_history": NonNullable<Json>,"emi": number | null,"id": string,"is_secured": boolean | null,"last_reported_on": string | null,"lender": string,"opened_on": string | null,"overdue": number | null,"ownership": string | null,"rate": number | null,"report_id": string,"sanctioned": number | null,"settled": boolean,"status": string,"tenure_months": number | null,"type": string,"updated_at": string,"written_off": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "account_number_masked"?: string | null,"balance"?: number | null,"closed_on"?: string | null,"created_at"?: string,"credit_limit"?: number | null,"dpd_history"?: NonNullable<Json>,"emi"?: number | null,"id"?: string,"is_secured"?: boolean | null,"last_reported_on"?: string | null,"lender": string,"opened_on"?: string | null,"overdue"?: number | null,"ownership"?: string | null,"rate"?: number | null,"report_id": string,"sanctioned"?: number | null,"settled"?: boolean,"status": string,"tenure_months"?: number | null,"type": string,"updated_at"?: string,"written_off"?: boolean
                  }
                  Update: {
                    "account_number_masked"?: string | null,"balance"?: number | null,"closed_on"?: string | null,"created_at"?: string,"credit_limit"?: number | null,"dpd_history"?: NonNullable<Json>,"emi"?: number | null,"id"?: string,"is_secured"?: boolean | null,"last_reported_on"?: string | null,"lender"?: string,"opened_on"?: string | null,"overdue"?: number | null,"ownership"?: string | null,"rate"?: number | null,"report_id"?: string,"sanctioned"?: number | null,"settled"?: boolean,"status"?: string,"tenure_months"?: number | null,"type"?: string,"updated_at"?: string,"written_off"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "credit_accounts_report_id_fkey"
      columns: ["report_id"]
isOneToOne: false
      referencedRelation: "credit_reports"
      referencedColumns: ["id"]
    }
                  ]
                },"credit_enquiries": {
                  Row: {
                    "amount": number | null,"created_at": string,"date": string,"id": string,"lender": string,"purpose": string | null,"report_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount"?: number | null,"created_at"?: string,"date": string,"id"?: string,"lender": string,"purpose"?: string | null,"report_id": string,"updated_at"?: string
                  }
                  Update: {
                    "amount"?: number | null,"created_at"?: string,"date"?: string,"id"?: string,"lender"?: string,"purpose"?: string | null,"report_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "credit_enquiries_report_id_fkey"
      columns: ["report_id"]
isOneToOne: false
      referencedRelation: "credit_reports"
      referencedColumns: ["id"]
    }
                  ]
                },"credit_report_data": {
                  Row: {
                    "created_at": string,"derived_features": NonNullable<Json>,"extracted": NonNullable<Json>,"field_confidence": NonNullable<Json>,"id": string,"insights": NonNullable<Json>,"overrides": NonNullable<Json>,"parser_version": string,"report_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"derived_features"?: NonNullable<Json>,"extracted": NonNullable<Json>,"field_confidence"?: NonNullable<Json>,"id"?: string,"insights"?: NonNullable<Json>,"overrides"?: NonNullable<Json>,"parser_version": string,"report_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"derived_features"?: NonNullable<Json>,"extracted"?: NonNullable<Json>,"field_confidence"?: NonNullable<Json>,"id"?: string,"insights"?: NonNullable<Json>,"overrides"?: NonNullable<Json>,"parser_version"?: string,"report_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "credit_report_data_report_id_fkey"
      columns: ["report_id"]
isOneToOne: true
      referencedRelation: "credit_reports"
      referencedColumns: ["id"]
    }
                  ]
                },"credit_reports": {
                  Row: {
                    "anomaly_score": number | null,"bureau": string | null,"confidence": number | null,"created_at": string,"credit_score": number | null,"delete_after": string | null,"error": string | null,"expires_at": string | null,"file_sha256": string | null,"flags": NonNullable<Json>,"id": string,"mime_type": string,"report_date": string | null,"review_notes": string | null,"reviewed_at": string | null,"reviewed_by": string | null,"score_note": string | null,"source": string | null,"status": string,"storage_path": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "anomaly_score"?: number | null,"bureau"?: string | null,"confidence"?: number | null,"created_at"?: string,"credit_score"?: number | null,"delete_after"?: string | null,"error"?: string | null,"expires_at"?: string | null,"file_sha256"?: string | null,"flags"?: NonNullable<Json>,"id"?: string,"mime_type": string,"report_date"?: string | null,"review_notes"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"score_note"?: string | null,"source"?: string | null,"status"?: string,"storage_path": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "anomaly_score"?: number | null,"bureau"?: string | null,"confidence"?: number | null,"created_at"?: string,"credit_score"?: number | null,"delete_after"?: string | null,"error"?: string | null,"expires_at"?: string | null,"file_sha256"?: string | null,"flags"?: NonNullable<Json>,"id"?: string,"mime_type"?: string,"report_date"?: string | null,"review_notes"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"score_note"?: string | null,"source"?: string | null,"status"?: string,"storage_path"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "credit_reports_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "credit_reports_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"early_warnings": {
                  Row: {
                    "application_id": string,"created_at": string,"id": string,"miss_prob": number,"model_version": string,"month_no": number,"risk_band": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "application_id": string,"created_at"?: string,"id"?: string,"miss_prob": number,"model_version": string,"month_no": number,"risk_band": string,"updated_at"?: string
                  }
                  Update: {
                    "application_id"?: string,"created_at"?: string,"id"?: string,"miss_prob"?: number,"model_version"?: string,"month_no"?: number,"risk_band"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "early_warnings_application_id_fkey"
      columns: ["application_id"]
isOneToOne: false
      referencedRelation: "loan_applications"
      referencedColumns: ["id"]
    }
                  ]
                },"eligibility_assessments": {
                  Row: {
                    "conditions": NonNullable<Json>,"created_at": string,"expires_at": string,"failed_rules": NonNullable<Json>,"id": string,"inputs_hash": string,"model_version": string | null,"product_id": string,"report_id": string,"requested_amount": number | null,"requested_tenure_months": number | null,"status": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "conditions"?: NonNullable<Json>,"created_at"?: string,"expires_at": string,"failed_rules"?: NonNullable<Json>,"id"?: string,"inputs_hash": string,"model_version"?: string | null,"product_id": string,"report_id": string,"requested_amount"?: number | null,"requested_tenure_months"?: number | null,"status": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "conditions"?: NonNullable<Json>,"created_at"?: string,"expires_at"?: string,"failed_rules"?: NonNullable<Json>,"id"?: string,"inputs_hash"?: string,"model_version"?: string | null,"product_id"?: string,"report_id"?: string,"requested_amount"?: number | null,"requested_tenure_months"?: number | null,"status"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "eligibility_assessments_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "loan_products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "eligibility_assessments_report_id_fkey"
      columns: ["report_id"]
isOneToOne: false
      referencedRelation: "credit_reports"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "eligibility_assessments_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"kb_chunks": {
                  Row: {
                    "chunk_index": number,"content": string,"created_at": string,"document_id": string,"embedding": string | null,"id": string,"metadata": NonNullable<Json>,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "chunk_index": number,"content": string,"created_at"?: string,"document_id": string,"embedding"?: string | null,"id"?: string,"metadata"?: NonNullable<Json>,"updated_at"?: string
                  }
                  Update: {
                    "chunk_index"?: number,"content"?: string,"created_at"?: string,"document_id"?: string,"embedding"?: string | null,"id"?: string,"metadata"?: NonNullable<Json>,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "kb_chunks_document_id_fkey"
      columns: ["document_id"]
isOneToOne: false
      referencedRelation: "kb_documents"
      referencedColumns: ["id"]
    }
                  ]
                },"kb_documents": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"language": string,"metadata": NonNullable<Json>,"slug": string,"source_type": string,"status": string,"storage_path": string | null,"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"language"?: string,"metadata"?: NonNullable<Json>,"slug": string,"source_type": string,"status"?: string,"storage_path"?: string | null,"title": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"language"?: string,"metadata"?: NonNullable<Json>,"slug"?: string,"source_type"?: string,"status"?: string,"storage_path"?: string | null,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "kb_documents_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"loan_applications": {
                  Row: {
                    "amount": number,"apr": number | null,"assessment_id": string | null,"co_applicant": Json | null,"collateral": Json | null,"created_at": string,"decided_at": string | null,"decided_by": string | null,"decision_reason": string | null,"disbursed_at": string | null,"emi": number,"first_emi_date": string | null,"id": string,"processing_fee": number,"product_id": string,"purpose": string | null,"rate": number,"reference_no": string,"status": string,"submitted_at": string | null,"tenure_months": number,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"apr"?: number | null,"assessment_id"?: string | null,"co_applicant"?: Json | null,"collateral"?: Json | null,"created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"decision_reason"?: string | null,"disbursed_at"?: string | null,"emi": number,"first_emi_date"?: string | null,"id"?: string,"processing_fee"?: number,"product_id": string,"purpose"?: string | null,"rate": number,"reference_no"?: string,"status"?: string,"submitted_at"?: string | null,"tenure_months": number,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "amount"?: number,"apr"?: number | null,"assessment_id"?: string | null,"co_applicant"?: Json | null,"collateral"?: Json | null,"created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"decision_reason"?: string | null,"disbursed_at"?: string | null,"emi"?: number,"first_emi_date"?: string | null,"id"?: string,"processing_fee"?: number,"product_id"?: string,"purpose"?: string | null,"rate"?: number,"reference_no"?: string,"status"?: string,"submitted_at"?: string | null,"tenure_months"?: number,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "loan_applications_assessment_id_fkey"
      columns: ["assessment_id"]
isOneToOne: false
      referencedRelation: "eligibility_assessments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "loan_applications_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "loan_applications_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "loan_products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "loan_applications_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"loan_categories": {
                  Row: {
                    "created_at": string,"description": string,"icon": string,"id": string,"name": string,"slug": string,"sort_order": number,"tagline": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description": string,"icon": string,"id"?: string,"name": string,"slug": string,"sort_order"?: number,"tagline": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"description"?: string,"icon"?: string,"id"?: string,"name"?: string,"slug"?: string,"sort_order"?: number,"tagline"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"loan_products": {
                  Row: {
                    "active": boolean,"category_id": string,"content": NonNullable<Json>,"created_at": string,"description": string,"group": string,"id": string,"kind": string,"name": string,"parent_id": string | null,"rules": NonNullable<Json>,"slug": string,"sort_order": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"category_id": string,"content"?: NonNullable<Json>,"created_at"?: string,"description": string,"group": string,"id"?: string,"kind"?: string,"name": string,"parent_id"?: string | null,"rules"?: NonNullable<Json>,"slug": string,"sort_order"?: number,"updated_at"?: string
                  }
                  Update: {
                    "active"?: boolean,"category_id"?: string,"content"?: NonNullable<Json>,"created_at"?: string,"description"?: string,"group"?: string,"id"?: string,"kind"?: string,"name"?: string,"parent_id"?: string | null,"rules"?: NonNullable<Json>,"slug"?: string,"sort_order"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "loan_products_category_id_fkey"
      columns: ["category_id"]
isOneToOne: false
      referencedRelation: "loan_categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "loan_products_parent_id_fkey"
      columns: ["parent_id"]
isOneToOne: false
      referencedRelation: "loan_products"
      referencedColumns: ["id"]
    }
                  ]
                },"notifications": {
                  Row: {
                    "body": string,"channels": NonNullable<Json>,"created_at": string,"id": string,"link": string | null,"read": boolean,"title": string,"type": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"channels"?: NonNullable<Json>,"created_at"?: string,"id"?: string,"link"?: string | null,"read"?: boolean,"title": string,"type": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "body"?: string,"channels"?: NonNullable<Json>,"created_at"?: string,"id"?: string,"link"?: string | null,"read"?: boolean,"title"?: string,"type"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notifications_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"payments": {
                  Row: {
                    "amount": number,"created_at": string,"id": string,"order_id": string,"payment_id": string | null,"provider": string,"raw": NonNullable<Json>,"schedule_id": string,"status": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"created_at"?: string,"id"?: string,"order_id": string,"payment_id"?: string | null,"provider": string,"raw"?: NonNullable<Json>,"schedule_id": string,"status"?: string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "amount"?: number,"created_at"?: string,"id"?: string,"order_id"?: string,"payment_id"?: string | null,"provider"?: string,"raw"?: NonNullable<Json>,"schedule_id"?: string,"status"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "payments_schedule_id_fkey"
      columns: ["schedule_id"]
isOneToOne: false
      referencedRelation: "repayment_schedules"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payments_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"predictions": {
                  Row: {
                    "approval_prob": number,"assessment_id": string,"counterfactuals": NonNullable<Json>,"created_at": string,"default_prob": number,"id": string,"latency_ms": number | null,"max_safe_amount": number,"model_version": string,"narrative": string | null,"predicted_rate": number,"recommended_amount": number | null,"recommended_tenure": number | null,"risk_band": string,"shap": NonNullable<Json>,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "approval_prob": number,"assessment_id": string,"counterfactuals"?: NonNullable<Json>,"created_at"?: string,"default_prob": number,"id"?: string,"latency_ms"?: number | null,"max_safe_amount": number,"model_version": string,"narrative"?: string | null,"predicted_rate": number,"recommended_amount"?: number | null,"recommended_tenure"?: number | null,"risk_band": string,"shap"?: NonNullable<Json>,"updated_at"?: string
                  }
                  Update: {
                    "approval_prob"?: number,"assessment_id"?: string,"counterfactuals"?: NonNullable<Json>,"created_at"?: string,"default_prob"?: number,"id"?: string,"latency_ms"?: number | null,"max_safe_amount"?: number,"model_version"?: string,"narrative"?: string | null,"predicted_rate"?: number,"recommended_amount"?: number | null,"recommended_tenure"?: number | null,"risk_band"?: string,"shap"?: NonNullable<Json>,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "predictions_assessment_id_fkey"
      columns: ["assessment_id"]
isOneToOne: true
      referencedRelation: "eligibility_assessments"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "address_line1": string | null,"address_line2": string | null,"city": string | null,"completeness": number,"created_at": string,"dependants": number | null,"dob": string | null,"email": string | null,"employer_name": string | null,"employment_type": string | null,"existing_emis": number | null,"existing_emis_overridden": boolean,"full_name": string | null,"gender": string | null,"id": string,"language": string,"monthly_expenses": number | null,"monthly_income": number | null,"other_income": number | null,"pan_hash": string | null,"pan_masked": string | null,"phone": string | null,"pincode": string | null,"profession": string | null,"referral_code": string | null,"residence_type": string | null,"role": string,"state": string | null,"total_experience_years": number | null,"updated_at": string,"years_in_current_job": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "address_line1"?: string | null,"address_line2"?: string | null,"city"?: string | null,"completeness"?: number,"created_at"?: string,"dependants"?: number | null,"dob"?: string | null,"email"?: string | null,"employer_name"?: string | null,"employment_type"?: string | null,"existing_emis"?: number | null,"existing_emis_overridden"?: boolean,"full_name"?: string | null,"gender"?: string | null,"id": string,"language"?: string,"monthly_expenses"?: number | null,"monthly_income"?: number | null,"other_income"?: number | null,"pan_hash"?: string | null,"pan_masked"?: string | null,"phone"?: string | null,"pincode"?: string | null,"profession"?: string | null,"referral_code"?: string | null,"residence_type"?: string | null,"role"?: string,"state"?: string | null,"total_experience_years"?: number | null,"updated_at"?: string,"years_in_current_job"?: number | null
                  }
                  Update: {
                    "address_line1"?: string | null,"address_line2"?: string | null,"city"?: string | null,"completeness"?: number,"created_at"?: string,"dependants"?: number | null,"dob"?: string | null,"email"?: string | null,"employer_name"?: string | null,"employment_type"?: string | null,"existing_emis"?: number | null,"existing_emis_overridden"?: boolean,"full_name"?: string | null,"gender"?: string | null,"id"?: string,"language"?: string,"monthly_expenses"?: number | null,"monthly_income"?: number | null,"other_income"?: number | null,"pan_hash"?: string | null,"pan_masked"?: string | null,"phone"?: string | null,"pincode"?: string | null,"profession"?: string | null,"referral_code"?: string | null,"residence_type"?: string | null,"role"?: string,"state"?: string | null,"total_experience_years"?: number | null,"updated_at"?: string,"years_in_current_job"?: number | null
                  }
                  Relationships: [
                    
                  ]
                },"repayment_schedules": {
                  Row: {
                    "application_id": string,"closing_balance": number,"created_at": string,"due_date": string,"emi": number,"id": string,"interest": number,"month_no": number,"opening_balance": number,"paid_amount": number,"paid_at": string | null,"principal": number,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "application_id": string,"closing_balance": number,"created_at"?: string,"due_date": string,"emi": number,"id"?: string,"interest": number,"month_no": number,"opening_balance": number,"paid_amount"?: number,"paid_at"?: string | null,"principal": number,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "application_id"?: string,"closing_balance"?: number,"created_at"?: string,"due_date"?: string,"emi"?: number,"id"?: string,"interest"?: number,"month_no"?: number,"opening_balance"?: number,"paid_amount"?: number,"paid_at"?: string | null,"principal"?: number,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "repayment_schedules_application_id_fkey"
      columns: ["application_id"]
isOneToOne: false
      referencedRelation: "loan_applications"
      referencedColumns: ["id"]
    }
                  ]
                },"support_tickets": {
                  Row: {
                    "assigned_to": string | null,"body": string,"context": NonNullable<Json>,"created_at": string,"id": string,"status": string,"subject": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_to"?: string | null,"body": string,"context"?: NonNullable<Json>,"created_at"?: string,"id"?: string,"status"?: string,"subject": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "assigned_to"?: string | null,"body"?: string,"context"?: NonNullable<Json>,"created_at"?: string,"id"?: string,"status"?: string,"subject"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "support_tickets_assigned_to_fkey"
      columns: ["assigned_to"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "support_tickets_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "list_my_sessions":
{ Args: Record<PropertyKey, never>; Returns: {
              "created_at": string,"id": string,"ip": unknown,"last_active_at": string,"user_agent": string
            }[]
                           },
"match_kb_chunks":
{ Args: { "match_count"?: number,"min_similarity"?: number,"query_embedding": string }; Returns: {
              "content": string,"document_id": string,"id": string,"similarity": number,"slug": string,"title": string
            }[]
                           },
"my_assessment_gate":
{ Args: Record<PropertyKey, never>; Returns: {
              "profile_complete": boolean,"report_expires_at": string,"report_id": string
            }[]
                           },
"revoke_my_session":
{ Args: { "target_session": string }; Returns: boolean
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

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            
          }
        }
} as const
