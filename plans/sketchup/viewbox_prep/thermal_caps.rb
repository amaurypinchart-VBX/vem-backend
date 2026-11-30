# encoding: UTF-8
# Viewbox — capots isolants de l'étude thermique VEM remis dans le modèle (1.6.0).
#
# Dans VEM, l'étude thermique décide où poser les capots PIR (poteaux de jonction, angles, côtés de rive, jonctions
# de toiture / plancher) et leur donne un code C1, C2… (plan des capots). « ⬇ Capots pour SketchUp » (étape 3 Capots)
# donne un fichier .json : chaque capot = un ou plusieurs blocs (origine + trois arêtes, en mm, repère SketchUp).
# Extensions › Viewbox › Importer les capots de l'étude thermique… les dessine à leur place :
#   - un groupe « Capots thermiques (VEM) » qui contient un groupe par endroit (« C1 — Angle sortant (VBX-01) ») ;
#   - une balise par code (« Capots thermiques C1 — … ») pour les montrer / cacher, une matière colorée par code ;
#   - attributs viewbox / thermalCap sur chaque groupe (code, endroit) ;
#   - une seule opération : Ctrl+Z enlève tout ; réimporter remplace les capots déjà importés (ou les garde).
# Le reste du modèle n'est pas touché ; ces groupes ne sont pas exportés comme accessoires (catégorie IGNORER).

module Viewbox
  module Prep
    CAPS_FORMAT = 'vem-capots-thermiques'.freeze
    CAPS_GROUP = 'Capots thermiques (VEM)'.freeze
    CAPS_TAG = 'Capots thermiques'.freeze
    MM = 25.4
    # sommets d'un bloc : bit 1 = +u, bit 2 = +v, bit 4 = +w ; 6 faces
    BOX_FACES = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]].freeze

    def self.vec3?(v) = v.is_a?(Array) && v.size == 3 && v.all? { |x| x.is_a?(Numeric) && x.finite? }

    # Lecture et contrôle du fichier (sans SketchUp) : lève ArgumentError avec un message clair.
    def self.read_caps_file(text)
      data = begin
        JSON.parse(text)
      rescue JSON::ParserError
        raise ArgumentError, 'Fichier illisible (ce n’est pas du JSON).'
      end
      raise ArgumentError, 'Ce fichier n’est pas un fichier de capots de l’étude thermique VEM.' unless data.is_a?(Hash) && data['format'] == CAPS_FORMAT
      raise ArgumentError, "Version de fichier #{data['version']} inconnue de l’extension #{VERSION} : mets l’extension à jour." unless data['version'] == 1
      raise ArgumentError, 'Coordonnées inattendues (le fichier doit être en mm, repère SketchUp).' unless data['units'] == 'mm' && data['axes'] == 'sketchup'
      caps = data['caps']
      raise ArgumentError, 'Aucun capot dans le fichier.' unless caps.is_a?(Array) && !caps.empty?
      caps.each_with_index do |c, i|
        boxes = c['boxes']
        ok = c['code'].is_a?(String) && boxes.is_a?(Array) && !boxes.empty? && boxes.all? { |b| b.is_a?(Hash) && %w[origin u v w].all? { |k| vec3?(b[k]) } }
        raise ArgumentError, "Capot n° #{i + 1} incomplet (code ou blocs manquants)." unless ok
      end
      data['codes'] = [] unless data['codes'].is_a?(Array)
      data
    end

    # Les 8 sommets d'un bloc, en mm.
    def self.box_corners(b)
      o, u, v, w = b.values_at('origin', 'u', 'v', 'w')
      (0..7).map { |i| (0..2).map { |k| o[k] + (i & 1 == 1 ? u[k] : 0) + (i & 2 == 2 ? v[k] : 0) + (i & 4 == 4 ? w[k] : 0) } }
    end

    # Nom de balise d'un code : « Capots thermiques C1 — Angles sortants — capot PIR 40 mm extérieur ».
    def self.caps_tag_name(code, text) = "#{CAPS_TAG} #{code}#{text.to_s.empty? ? '' : " — #{text}"}"[0, 120]

    def self.hex_rgb(hex)
      m = hex.to_s.match(/\A#?([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})\z/)
      m ? m.captures.map { |x| x.to_i(16) } : [22, 163, 74]
    end

    def self.caps_groups(model) = model.entities.select { |e| e.is_a?(Sketchup::Group) && e.name == CAPS_GROUP }

    # Dessine les capots ; renvoie { groups:, boxes:, codes: { 'C1' => n } }.
    def self.import_caps(model, data, replace: true)
      model.start_operation('Capots thermiques VEM', true)
      begin
        old = caps_groups(model)
        model.entities.erase_entities(old) if replace && !old.empty?
        top = model.entities.add_group
        top.name = CAPS_GROUP
        top.set_attribute(DICT, 'userCategory', C::IGNORE) # pas exporté comme accessoire
        top.set_attribute(DICT, 'thermalCaps', JSON.generate({ 'model' => data['model'], 'date' => data['date'] }))
        styles = {}
        data['codes'].each do |c|
          code = c['code'].to_s
          tag = model.layers[caps_tag_name(code, c['text'])] || model.layers.add(caps_tag_name(code, c['text']))
          mat_name = "Capot thermique #{code}"
          mat = model.materials[mat_name] || model.materials.add(mat_name)
          if mat.respond_to?(:color=) && defined?(Sketchup::Color)
            mat.color = Sketchup::Color.new(*hex_rgb(c['color']))
            mat.alpha = 0.75 if mat.respond_to?(:alpha=)
          end
          styles[code] = [tag, mat]
        end
        counts = Hash.new(0)
        boxes = 0
        data['caps'].each do |cap|
          code = cap['code']
          unless styles[code]
            tag = model.layers[caps_tag_name(code, '')] || model.layers.add(caps_tag_name(code, ''))
            styles[code] = [tag, nil]
          end
          tag, mat = styles[code]
          g = top.entities.add_group
          g.name = "#{code} — #{cap['label']}"[0, 160]
          g.layer = tag
          g.material = mat if mat
          g.set_attribute(DICT, 'thermalCap', JSON.generate({ 'code' => code, 'location' => cap['location'] }))
          cap['boxes'].each do |b|
            pts = box_corners(b).map { |p| Geom::Point3d.new(p[0] / MM, p[1] / MM, p[2] / MM) }
            BOX_FACES.each do |f|
              g.entities.add_face(f.map { |i| pts[i] })
            rescue ArgumentError
              next # face dégénérée (bloc très mince) : on garde les autres
            end
            boxes += 1
          end
          counts[code] += 1
        end
        model.commit_operation
        { groups: data['caps'].size, boxes: boxes, codes: counts }
      rescue StandardError
        model.abort_operation
        raise
      end
    end

    def self.import_caps_dialog(model = Sketchup.active_model)
      path = UI.openpanel('Capots de l’étude thermique VEM (.json)', '', 'Capots VEM|*.json||')
      return unless path
      data = read_caps_file(File.read(path, encoding: 'UTF-8'))
      replace = true
      unless caps_groups(model).empty?
        replace = UI.messagebox("Des capots de l’étude thermique sont déjà dans le modèle.\n\nOui = les remplacer par ceux de ce fichier\nNon = garder les anciens et ajouter ceux-ci", MB_YESNO) == IDYES
      end
      res = import_caps(model, data, replace: replace)
      lines = res[:codes].sort.map { |code, n| "  #{code} : #{n} endroit(s)" }
      skipped = Array(data['skipped']).size
      UI.messagebox("✓ #{res[:groups]} capot(s) dessiné(s) dans le groupe « #{CAPS_GROUP} »\n\n#{lines.join("\n")}\n\n" \
                    "Une balise par code (fenêtre Balises) pour les montrer / cacher. Ctrl+Z pour annuler." \
                    "#{skipped.positive? ? "\n\n#{skipped} endroit(s) n’ont pas pu être placés (voir l’étude dans VEM)." : ''}")
    rescue ArgumentError => e
      UI.messagebox("Capots non importés : #{e.message}")
    end
  end
end
