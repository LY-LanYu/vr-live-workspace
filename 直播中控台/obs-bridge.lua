local obs = obslua
local root = (os.getenv("LOCALAPPDATA") or "") .. "/VRChatPersonalStreaming/Dashboard/"
local last_id = ""
local last_error = ""
local last_scene = ""
local stopped_sender = "__dashboard_spout_paused__"
local managed_sender_key = "dashboard_spout_sender"
local managed_poll_key = "dashboard_spout_poll_ms"
local formats = {
    landscape = { collection = "LANYUVU 单画幅横屏", profile = "OBS 直推 · 横屏", marker = "横" },
    portrait = { collection = "LANYUVU 单画幅竖屏", profile = "OBS 直推 · 竖屏", marker = "竖" }
}
local scenes = {
    ["lanyu-standby"] = "LANYUVU · 横 · STANDBY",
    ["lanyu-chat"] = "LANYUVU · 横 · 纯聊天",
    ["lanyu-game"] = "LANYUVU · 横 · 游戏＋模型",
    ["yuleng-standby"] = "YULENG · 横 · STANDBY",
    ["yuleng-chat"] = "YULENG · 横 · 纯聊天",
    ["yuleng-game"] = "YULENG · 横 · 游戏＋模型"
}

local function is_audio(source)
    return bit.band(obs.obs_source_get_output_flags(source), obs.OBS_SOURCE_AUDIO) ~= 0
end

local function each_source(callback)
    local sources = obs.obs_enum_sources()
    if not sources then return end
    for _, source in ipairs(sources) do callback(source) end
    obs.source_list_release(sources)
end

local function sync_spout(source)
    local settings = obs.obs_source_get_settings(source)
    local sender = obs.obs_data_get_string(settings, managed_sender_key)
    if sender == "" then
        obs.obs_data_release(settings)
        return
    end
    local selected = obs.obs_data_get_string(settings, "spoutsenders")
    local poll = obs.obs_data_get_int(settings, "tickspeedlimit")
    local normal_poll = obs.obs_data_get_int(settings, managed_poll_key)
    local changed = false
    if selected ~= stopped_sender and selected ~= "" then
        if selected ~= sender or poll ~= normal_poll then
            sender = selected
            normal_poll = poll
            obs.obs_data_set_string(settings, managed_sender_key, sender)
            obs.obs_data_set_int(settings, managed_poll_key, normal_poll)
            changed = true
        end
    end
    local showing = obs.obs_source_showing(source)
    local desired_sender = showing and sender or stopped_sender
    local desired_poll = showing and normal_poll or 60000
    if changed or selected ~= desired_sender or poll ~= desired_poll then
        obs.obs_data_set_string(settings, "spoutsenders", desired_sender)
        obs.obs_data_set_int(settings, "tickspeedlimit", desired_poll)
        obs.obs_source_update(source, settings)
    end
    obs.obs_data_release(settings)
    return showing
end

local function current_format()
    local collection = obs.obs_frontend_get_current_scene_collection()
    for key, format in pairs(formats) do
        if collection == format.collection then return key end
    end
    return ""
end

local function camera_state()
    local output = obs.obs_frontend_get_virtualcam_output()
    if not output then return false, 0, 0 end
    local active = obs.obs_output_active(output)
    local width = active and obs.obs_output_get_width(output) or 0
    local height = active and obs.obs_output_get_height(output) or 0
    obs.obs_output_release(output)
    return active, width, height
end

local function refresh_standby(host, format)
    local names = { lanyu = "LANYUVU", yuleng = "YULENG" }
    if not names[host] or not formats[format] then return false end
    local media = root .. "standby-media/"
    local file = io.open(media .. host .. ".json", "rb")
    if not file then return false end
    local payload = file:read(4096)
    file:close()
    local manifest = payload and obs.obs_data_create_from_json(payload)
    if not manifest then return false end
    local movie = obs.obs_data_get_string(manifest, format)
    obs.obs_data_release(manifest)
    if not movie:match("^[%w%-]+%.mp4$") then return false end
    local path = media .. movie
    file = io.open(path, "rb")
    if not file then return false end
    file:close()
    local source = obs.obs_get_source_by_name(names[host] .. " · " .. format .. " · 待机影片")
    if not source then return false end
    local valid = obs.obs_source_get_id(source) == "ffmpeg_source"
    if valid then
        local settings = obs.obs_source_get_settings(source)
        if obs.obs_data_get_string(settings, "local_file") ~= path then
            obs.obs_data_set_string(settings, "local_file", path)
            obs.obs_source_update(source, settings)
        end
        obs.obs_data_release(settings)
    end
    obs.obs_source_release(source)
    return valid
end

local function execute(command)
    local action = obs.obs_data_get_string(command, "action")
    local target = obs.obs_data_get_string(command, "target")
    if action == "format" then
        local format = formats[target]
        if not format then return "未知画幅" end
        if obs.obs_frontend_streaming_active() or obs.obs_frontend_recording_active()
            or obs.obs_frontend_replay_buffer_active() or camera_state() then
            return "请先停止 OBS 输出再切换画幅"
        end
        if obs.obs_frontend_get_current_profile() ~= format.profile then
            obs.obs_frontend_set_current_profile(format.profile)
        end
        if current_format() ~= target then
            obs.obs_frontend_set_current_scene_collection(format.collection)
        end
    elseif action == "scene" then
        local format = formats[current_format()]
        local name = scenes[target]
        if format and name then name = name:gsub(" · 横 · ", " · " .. format.marker .. " · ", 1) end
        local source = name and obs.obs_get_source_by_name(name)
        if not source then return "场景未加载" end
        obs.obs_frontend_set_current_scene(source)
        obs.obs_source_release(source)
    elseif action == "mute" or action == "volume" then
        local source = obs.obs_get_source_by_name(target)
        if not source then return "音源已不存在" end
        local audio = is_audio(source)
        if audio and action == "mute" then
            obs.obs_source_set_muted(source, obs.obs_data_get_bool(command, "value"))
        elseif audio then
            local db = obs.obs_data_get_double(command, "value")
            if db >= -60 and db <= 0 then
                obs.obs_source_set_volume(source, 10 ^ (db / 20))
            end
        end
        obs.obs_source_release(source)
        if not audio then return "来源没有音频" end
    elseif action == "setVirtualCamera" then
        local enabled = obs.obs_data_get_bool(command, "value")
        if enabled and current_format() ~= "portrait" then return "抖音预览需要先切到竖屏" end
        if enabled ~= obs.obs_frontend_virtualcam_active() then
            if enabled then obs.obs_frontend_start_virtualcam()
            else obs.obs_frontend_stop_virtualcam() end
        end
    elseif action == "endOutput" then
        if obs.obs_frontend_streaming_active() then
            obs.obs_frontend_streaming_stop()
        end
        local output = obs.obs_frontend_get_virtualcam_output()
        if output then
            if obs.obs_output_active(output) then obs.obs_output_stop(output) end
            obs.obs_output_release(output)
        end
    elseif action == "refreshStandby" then
        if not refresh_standby(target, current_format()) then return "未找到该主播的待机影片" end
    elseif action == "refreshSkin" then
        local prefix = target == "lanyu" and "LANYUVU · " or target == "yuleng" and "YULENG · "
        if not prefix then return "无效主播" end
        local count = 0
        each_source(function(source)
            local name = obs.obs_source_get_name(source)
            if obs.obs_source_get_id(source) == "browser_source" and name:sub(1, #prefix) == prefix then
                local props = obs.obs_source_properties(source)
                if props then
                    local button = obs.obs_properties_get(props, "refreshnocache")
                    if button then
                        obs.obs_property_button_clicked(button, source)
                        count = count + 1
                    end
                    obs.obs_properties_destroy(props)
                end
            end
        end)
        if count == 0 then return "未找到该主播的网页皮肤" end
    else
        return "未知操作"
    end
    return ""
end

local function update()
    local file = io.open(root .. "command.json", "rb")
    if file then
        local payload = file:read(16384)
        file:close()
        local command = payload and obs.obs_data_create_from_json(payload)
        if command then
            local id = obs.obs_data_get_string(command, "id")
            if id ~= "" and id ~= last_id then
                last_id = id
                local age = os.time() - obs.obs_data_get_int(command, "time")
                if age >= -2 and age <= 12 then
                    local ok, result = pcall(execute, command)
                    last_error = ok and result or "OBS 操作执行失败"
                    if not ok then obs.script_log(obs.LOG_ERROR, tostring(result)) end
                else
                    last_error = "操作已过期"
                end
            end
            obs.obs_data_release(command)
        end
    end

    local state = obs.obs_data_create()
    obs.obs_data_set_int(state, "time", os.time())
    obs.obs_data_set_string(state, "ack", last_id)
    obs.obs_data_set_string(state, "error", last_error)
    obs.obs_data_set_bool(state, "streaming", obs.obs_frontend_streaming_active())
    obs.obs_data_set_bool(state, "recording", obs.obs_frontend_recording_active())
    obs.obs_data_set_string(state, "format", current_format())
    obs.obs_data_set_string(state, "profile", obs.obs_frontend_get_current_profile() or "")
    local camera, width, height = camera_state()
    obs.obs_data_set_bool(state, "virtualCamera", camera)
    obs.obs_data_set_int(state, "cameraWidth", width)
    obs.obs_data_set_int(state, "cameraHeight", height)
    local current = obs.obs_frontend_get_current_scene()
    if current then
        local name = obs.obs_source_get_name(current)
        obs.obs_data_set_string(state, "scene", name)
        if name ~= last_scene then
            last_scene = name
            if name:match(" · STANDBY$") then
                local host = name:match("^LANYUVU · ") and "lanyu" or name:match("^YULENG · ") and "yuleng"
                refresh_standby(host, current_format())
            end
        end
        obs.obs_source_release(current)
    end

    local audio = obs.obs_data_array_create()
    local spout = obs.obs_data_array_create()
    each_source(function(source)
        if obs.obs_source_get_id(source) == "spout_capture" then
            local showing = sync_spout(source)
            if showing ~= nil then
                local entry = obs.obs_data_create()
                obs.obs_data_set_string(entry, "name", obs.obs_source_get_name(source))
                obs.obs_data_set_bool(entry, "enabled", showing)
                obs.obs_data_array_push_back(spout, entry)
                obs.obs_data_release(entry)
            end
        end
        if is_audio(source) then
            local entry = obs.obs_data_create()
            obs.obs_data_set_string(entry, "name", obs.obs_source_get_name(source))
            obs.obs_data_set_bool(entry, "muted", obs.obs_source_muted(source))
            obs.obs_data_set_bool(entry, "active", obs.obs_source_active(source))
            local volume = obs.obs_source_get_volume(source)
            local db = volume > 0 and 20 * math.log10(volume) or -60
            obs.obs_data_set_double(entry, "db", math.floor(db * 10 + 0.5) / 10)
            obs.obs_data_array_push_back(audio, entry)
            obs.obs_data_release(entry)
        end
    end)
    obs.obs_data_set_array(state, "audio", audio)
    obs.obs_data_array_release(audio)
    obs.obs_data_set_array(state, "spout", spout)
    obs.obs_data_array_release(spout)
    local out = io.open(root .. "state.json", "wb")
    if out then
        out:write(obs.obs_data_get_json(state))
        out:close()
    end
    obs.obs_data_release(state)
end

function script_description() return "本地直播中控台：双主播切场、皮肤刷新和音源控制。" end
function script_load()
    obs.timer_add(update, 400)
end
function script_unload()
    obs.timer_remove(update)
    os.remove(root .. "state.json")
end
